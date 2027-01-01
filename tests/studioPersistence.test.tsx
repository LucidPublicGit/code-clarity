// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '@/App';
import { SAMPLE_UNREAL_CL as sample } from '@/data/sampleUnrealCl';
import { loadReviewSession, saveReviewSession } from '@/lib/workspaceShell';
import * as storage from '@/lib/storage';
import { createReviewFeedbackPatch } from '@/lib/reviewExporter';
import type { OverviewViewProps } from '@/components/OverviewView';

const other = { ...sample, id: 'second', title: 'Second briefing' };

vi.mock('@/components/OverviewView', () => ({
  OverviewView: ({ doc, reviewSession, onUpdateDocMeta, onOpenImport }: OverviewViewProps) => (
    <>
      <span>{doc.title}</span>
      <span>{reviewSession?.reviewerNotes}</span>
      <button onClick={() => onUpdateDocMeta?.({ title: `${doc.title}!` })}>Edit draft</button>
      <button onClick={onOpenImport}>Load another</button>
    </>
  ),
}));

vi.mock('@/components/ImportModal', () => ({
  ImportModal: ({ onLoadedDocument, onClose }: { onLoadedDocument: (doc: typeof sample) => void; onClose: () => void }) => (
    <button onClick={() => { onLoadedDocument(other); onClose(); }}>Use second</button>
  ),
}));

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));
  vi.spyOn(storage, 'loadActiveDocument').mockResolvedValue(null);
  vi.spyOn(storage, 'saveActiveDocument').mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function observeWrites() {
  const store = localStorage;
  const write = vi.fn(store.setItem.bind(store));
  vi.stubGlobal('localStorage', new Proxy(store, {
    get: (target, key) => key === 'setItem' ? write : Reflect.get(target, key),
  }));
  return write;
}

function drop(doc: typeof sample) {
  const file = new File([JSON.stringify(doc)], 'brief.clarity.json');
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [file] } });
}

it('restores and switches reviews without even a transient write under the wrong key', async () => {
  for (const doc of [sample, other]) {
    saveReviewSession(doc.id, { ...loadReviewSession(doc), reviewerNotes: doc.id, checkedFileIds: [doc.id] });
  }
  const writes = observeWrites();
  vi.mocked(storage.loadActiveDocument).mockResolvedValue(other);
  render(<App />);
  await screen.findByText(other.id);
  drop(sample);
  await screen.findByText(sample.id);
  drop(other);
  await screen.findByText(other.id);
  expect(writes.mock.calls.filter(([key]) => key.startsWith('code-clarity.review-session'))).toEqual([]);
  sendFeedback(other);
  await waitFor(() => expect(writes.mock.calls.some(([key]) => key.startsWith('code-clarity.review-session'))).toBe(true));
  for (const [key, value] of writes.mock.calls) {
    if (key.startsWith('code-clarity.review-session')) expect(key.endsWith(`:${JSON.parse(value).reviewerNotes}`)).toBe(true);
  }
  for (const doc of [sample, other]) expect(loadReviewSession(doc).checkedFileIds).toEqual([doc.id]);
});

it('guards load and drop, keeps the edit on cancel, and saves a confirmed replacement once', async () => {
  render(<App />);
  fireEvent.click(screen.getByText('Edit draft'));
  fireEvent.click(screen.getByText('Load another'));
  fireEvent.click(await screen.findByText('Use second'));
  fireEvent.click(await screen.findByText('Cancel'));
  expect(within(screen.getByRole('main')).getByText(`${sample.title}!`)).toBeTruthy();
  expect(storage.saveActiveDocument).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  drop(other);
  fireEvent.click(await screen.findByRole('button', { name: 'Replace briefing' }));
  expect(await within(screen.getByRole('main')).findByText(other.title)).toBeTruthy();
  expect(storage.saveActiveDocument).toHaveBeenCalledTimes(2);
});

it('ignores a late success and retries the latest failed draft', async () => {
  const first = Promise.withResolvers<{ ok: boolean }>();
  vi.mocked(storage.saveActiveDocument).mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ok: false });
  render(<App />);
  fireEvent.click(screen.getByText('Edit draft'));
  expect(screen.getByText('Saving…')).toBeTruthy();
  fireEvent.click(screen.getByText('Edit draft'));
  await screen.findByText('Download draft');
  await act(async () => first.resolve({ ok: true }));
  fireEvent.click(screen.getByText('Retry save'));
  await screen.findByText('Draft saved locally');
  expect(storage.saveActiveDocument).toHaveBeenLastCalledWith(expect.objectContaining({ title: `${sample.title}!!` }));
});

function sendFeedback(doc: typeof sample) {
  const patch = createReviewFeedbackPatch({ document: doc, reviewer: 'Alex', verdict: 'approve', reviewerNotes: doc.id });
  const file = new File([JSON.stringify(patch)], 'notes.review.json');
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [file] } });
}

it('offers separate backups when review storage and import autosave both fail', async () => {
  vi.mocked(storage.saveActiveDocument).mockRejectedValueOnce(new Error('quota'));
  render(<App />);
  const original = localStorage.setItem.bind(localStorage);
  observeWrites().mockImplementation((key, value) => {
    if (key.startsWith('code-clarity.review-session')) throw new Error('quota');
    original(key, value);
  });
  sendFeedback(sample);
  await screen.findByText('Export feedback');
  expect(screen.getByText('Download draft')).toBeTruthy();
  fireEvent.click(screen.getByText('Retry save'));
  await screen.findByText('Still unable to save. Download a backup before leaving.');
  vi.unstubAllGlobals();
  fireEvent.click(screen.getByText('Retry save'));
  await screen.findByText('Draft saved locally');
});
