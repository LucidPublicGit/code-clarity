import type { ClarityDocument, CodeLine } from '@shared/schema';

function makeLines(spec: Array<[string, 'context' | 'added' | 'removed']>): CodeLine[] {
  let lineNumber = 1;
  let oldLineNumber = 1;
  return spec.map(([text, change]) => {
    if (change === 'added') {
      return { lineNumber: lineNumber++, text, change };
    }
    if (change === 'removed') {
      return { lineNumber, oldLineNumber: oldLineNumber++, text, change };
    }
    return { lineNumber: lineNumber++, oldLineNumber: oldLineNumber++, text, change };
  });
}

const headerLines = makeLines([
  ['#pragma once', 'context'],
  ['', 'context'],
  ['#include "CoreMinimal.h"', 'context'],
  ['#include "Abilities/GameplayAbility.h"', 'context'],
  ['#include "GameplayTagContainer.h"', 'context'],
  ['#include "ParryGameplayAbility.generated.h"', 'context'],
  ['', 'context'],
  ['// Fixed-size server record of an active parry window for lag compensation', 'added'],
  ['struct FParryWindowSnapshot', 'added'],
  ['{', 'added'],
  ['    float ServerStartTime = 0.f;', 'added'],
  ['    float ServerEndTime = 0.f;', 'added'],
  ['    FVector_NetQuantizeNormal FacingNormal = FVector::ForwardVector;', 'added'],
  ['    int16 PredictionKeyId = 0;', 'added'],
  ['    bool bValid = false;', 'added'],
  ['};', 'added'],
  ['', 'added'],
  ['struct FParryHistoryRingBuffer', 'added'],
  ['{', 'added'],
  ['    static constexpr int32 Capacity = 16;', 'added'],
  ['    TStaticArray<FParryWindowSnapshot, Capacity> Slots;', 'added'],
  ['    int32 WriteIndex = 0;', 'added'],
  ['', 'added'],
  ['    void PushSnapshot(const FParryWindowSnapshot& Snapshot);', 'added'],
  ['    const FParryWindowSnapshot* FindActiveAtTime(float RewoundServerTime) const;', 'added'],
  ['};', 'added'],
  ['', 'context'],
  ['UCLASS(ClassGroup=(Combat), meta=(BlueprintSpawnableComponent))', 'added'],
  ['class VANGUARD_API UParryRewindComponent : public UActorComponent', 'added'],
  ['{', 'added'],
  ['    GENERATED_BODY()', 'added'],
  ['public:', 'added'],
  ['    void RecordParryWindow(float ServerTime, float WindowSeconds, const FVector& FacingDir, int16 PredictionKeyId);', 'added'],
  ['    bool EvaluateLagCompensatedParry(const FVector& IncomingAttackDir, float ClientPingSeconds, float CurrentServerTime) const;', 'added'],
  ['', 'added'],
  ['    UPROPERTY(EditDefaultsOnly, Category = "Combat|Parry")', 'added'],
  ['    float MaxRewindSeconds = 0.15f;', 'added'],
  ['', 'added'],
  ['    UPROPERTY(EditDefaultsOnly, Category = "Combat|Parry")', 'added'],
  ['    float MinParryArcCos = 0.50f; // 120-degree frontal cone', 'added'],
  ['', 'added'],
  ['private:', 'added'],
  ['    FParryHistoryRingBuffer ParryHistory;', 'added'],
  ['};', 'added'],
  ['', 'context'],
  ['UCLASS()', 'context'],
  ['class VANGUARD_API UParryGameplayAbility : public UGameplayAbility', 'context'],
  ['{', 'context'],
  ['    GENERATED_BODY()', 'context'],
  ['public:', 'context'],
  ['    UParryGameplayAbility();', 'context'],
  ['', 'context'],
  ['    virtual bool CanActivateAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayTagContainer* SourceTags, const FGameplayTagContainer* TargetTags, FGameplayTagContainer* OptionalRelevantTags) const override;', 'added'],
  ['    virtual void ActivateAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo, const FGameplayEventData* TriggerEventData) override;', 'context'],
  ['    virtual void EndAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo, bool bReplicateEndAbility, bool bWasCancelled) override;', 'context'],
  ['', 'context'],
  ['protected:', 'context'],
  ['    UFUNCTION()', 'context'],
  ['    void OnParryWindowExpired();', 'context'],
  ['', 'context'],
  ['    FGameplayTag ParryActiveTag;', 'added'],
  ['    FGameplayTag ParryCooldownTag;', 'added'],
  ['    FGameplayTag StaggeredTag;', 'added'],
  ['    float ParryWindowSeconds = 0.22f;', 'context'],
  ['    FActiveGameplayEffectHandle ActiveParryEffectHandle;', 'added'],
  ['};', 'context'],
]);

const cppLines = makeLines([
  ['#include "ParryGameplayAbility.h"', 'context'],
  ['#include "AbilitySystemComponent.h"', 'context'],
  ['#include "Abilities/Tasks/AbilityTask_WaitDelay.h"', 'added'],
  ['', 'context'],
  ['void FParryHistoryRingBuffer::PushSnapshot(const FParryWindowSnapshot& Snapshot)', 'added'],
  ['{', 'added'],
  ['    Slots[WriteIndex] = Snapshot;', 'added'],
  ['    WriteIndex = (WriteIndex + 1) % Capacity;', 'added'],
  ['}', 'added'],
  ['', 'added'],
  ['const FParryWindowSnapshot* FParryHistoryRingBuffer::FindActiveAtTime(float RewoundServerTime) const', 'added'],
  ['{', 'added'],
  ['    for (int32 i = 0; i < Capacity; ++i)', 'added'],
  ['    {', 'added'],
  ['        const FParryWindowSnapshot& Entry = Slots[i];', 'added'],
  ['        if (Entry.bValid && RewoundServerTime >= Entry.ServerStartTime && RewoundServerTime <= Entry.ServerEndTime)', 'added'],
  ['        {', 'added'],
  ['            return &Entry;', 'added'],
  ['        }', 'added'],
  ['    }', 'added'],
  ['    return nullptr;', 'added'],
  ['}', 'added'],
  ['', 'context'],
  ['UParryGameplayAbility::UParryGameplayAbility()', 'context'],
  ['{', 'context'],
  ['    NetExecutionPolicy = EGameplayAbilityNetExecutionPolicy::LocalPredicted;', 'added'],
  ['    ParryActiveTag = FGameplayTag::RequestGameplayTag(TEXT("State.Combat.ParryActive"));', 'added'],
  ['    ParryCooldownTag = FGameplayTag::RequestGameplayTag(TEXT("State.Combat.ParryCooldown"));', 'added'],
  ['    StaggeredTag = FGameplayTag::RequestGameplayTag(TEXT("State.Combat.Staggered"));', 'added'],
  ['}', 'context'],
  ['', 'context'],
  ['bool UParryGameplayAbility::CanActivateAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayTagContainer* SourceTags, const FGameplayTagContainer* TargetTags, FGameplayTagContainer* OptionalRelevantTags) const', 'added'],
  ['{', 'added'],
  ['    if (!Super::CanActivateAbility(Handle, ActorInfo, SourceTags, TargetTags, OptionalRelevantTags)) { return false; }', 'added'],
  ['    const UAbilitySystemComponent* ASC = ActorInfo ? ActorInfo->AbilitySystemComponent.Get() : nullptr;', 'added'],
  ['    if (!ASC) { return false; }', 'added'],
  ['    if (ASC->HasMatchingGameplayTag(ParryActiveTag) || ASC->HasMatchingGameplayTag(ParryCooldownTag) || ASC->HasMatchingGameplayTag(StaggeredTag)) { return false; }', 'added'],
  ['    return true;', 'added'],
  ['}', 'added'],
  ['', 'context'],
  ['void UParryGameplayAbility::ActivateAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo, const FGameplayEventData* TriggerEventData)', 'context'],
  ['{', 'context'],
  ['    if (!CommitAbility(Handle, ActorInfo, ActivationInfo)) { EndAbility(Handle, ActorInfo, ActivationInfo, true, true); return; }', 'context'],
  ['    UAbilitySystemComponent* ASC = ActorInfo->AbilitySystemComponent.Get();', 'context'],
  ['    FScopedPredictionWindow PredictionWindow(ASC, ActivationInfo.GetActivationPredictionKey());', 'added'],
  ['    ASC->AddLooseGameplayTag(ParryActiveTag);', 'added'],
  ['    if (AActor* Avatar = GetAvatarActorFromActorInfo())', 'context'],
  ['    {', 'context'],
  ['        if (UParryRewindComponent* RewindComp = Avatar->FindComponentByClass<UParryRewindComponent>())', 'added'],
  ['        {', 'added'],
  ['            const float Now = GetWorld()->GetTimeSeconds();', 'added'],
  ['            RewindComp->RecordParryWindow(Now, ParryWindowSeconds, Avatar->GetActorForwardVector(), ActivationInfo.GetActivationPredictionKey().Current);', 'added'],
  ['        }', 'added'],
  ['    }', 'context'],
  ['    UAbilityTask_WaitDelay* DelayTask = UAbilityTask_WaitDelay::WaitDelay(this, ParryWindowSeconds);', 'added'],
  ['    DelayTask->OnFinish.AddDynamic(this, &UParryGameplayAbility::OnParryWindowExpired);', 'added'],
  ['    DelayTask->ReadyForActivation();', 'added'],
  ['}', 'context'],
  ['', 'context'],
  ['void UParryRewindComponent::RecordParryWindow(float ServerTime, float WindowSeconds, const FVector& FacingDir, int16 PredictionKeyId)', 'added'],
  ['{', 'added'],
  ['    FParryWindowSnapshot Snapshot;', 'added'],
  ['    Snapshot.ServerStartTime = ServerTime;', 'added'],
  ['    Snapshot.ServerEndTime = ServerTime + WindowSeconds;', 'added'],
  ['    Snapshot.FacingNormal = FacingDir.GetSafeNormal2D();', 'added'],
  ['    Snapshot.PredictionKeyId = PredictionKeyId;', 'added'],
  ['    Snapshot.bValid = true;', 'added'],
  ['    ParryHistory.PushSnapshot(Snapshot);', 'added'],
  ['}', 'added'],
  ['', 'context'],
  ['bool UParryRewindComponent::EvaluateLagCompensatedParry(const FVector& IncomingAttackDir, float ClientPingSeconds, float CurrentServerTime) const', 'added'],
  ['{', 'added'],
  ['    const float ClampedRewind = FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds);', 'added'],
  ['    const float RewoundHitTime = CurrentServerTime - ClampedRewind;', 'added'],
  ['    const FParryWindowSnapshot* Match = ParryHistory.FindActiveAtTime(RewoundHitTime);', 'added'],
  ['    if (!Match) { return false; }', 'added'],
  ['    const FVector AttackDir2D = IncomingAttackDir.GetSafeNormal2D();', 'added'],
  ['    const float FacingDot = FVector::DotProduct(Match->FacingNormal, -AttackDir2D);', 'added'],
  ['    return FacingDot >= MinParryArcCos;', 'added'],
  ['}', 'added'],
  ['', 'context'],
  ['void UParryGameplayAbility::OnParryWindowExpired()', 'context'],
  ['{', 'context'],
  ['    EndAbility(CurrentSpecHandle, CurrentActorInfo, CurrentActivationInfo, true, false);', 'context'],
  ['}', 'context'],
  ['', 'context'],
  ['void UParryGameplayAbility::EndAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo, bool bReplicateEndAbility, bool bWasCancelled)', 'context'],
  ['{', 'context'],
  ['    if (UAbilitySystemComponent* ASC = ActorInfo ? ActorInfo->AbilitySystemComponent.Get() : nullptr)', 'context'],
  ['    {', 'context'],
  ['        bIsParryingLegacyFlag = false;', 'removed'],
  ['        ASC->RemoveLooseGameplayTag(ParryActiveTag);', 'added'],
  ['        if (ActiveParryEffectHandle.IsValid()) { ASC->RemoveActiveGameplayEffect(ActiveParryEffectHandle); }', 'added'],
  ['    }', 'context'],
  ['    Super::EndAbility(Handle, ActorInfo, ActivationInfo, bReplicateEndAbility, bWasCancelled);', 'context'],
  ['}', 'context'],
]);

const testLines = makeLines([
  ['#include "Misc/AutomationTest.h"', 'added'],
  ['#include "Combat/ParryGameplayAbility.h"', 'added'],
  ['', 'added'],
  ['IMPLEMENT_SIMPLE_AUTOMATION_TEST(FParryRewindAutomationTest, "Vanguard.Combat.ParryRewind", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)', 'added'],
  ['', 'added'],
  ['bool FParryRewindAutomationTest::RunTest(const FString& Parameters)', 'added'],
  ['{', 'added'],
  ['    UParryRewindComponent* RewindComp = NewObject<UParryRewindComponent>();', 'added'],
  ['    RewindComp->MaxRewindSeconds = 0.15f;', 'added'],
  ['    RewindComp->MinParryArcCos = 0.50f;', 'added'],
  ['    RewindComp->RecordParryWindow(10.00f, 0.22f, FVector(1.f, 0.f, 0.f), 42);', 'added'],
  ['', 'added'],
  ['    // 1. Nominal 110ms ping: hit at 10.30s rewinds to 10.19s (inside [10.00, 10.22])', 'added'],
  ['    TestTrue(TEXT("110ms ping frontal parry succeeds"), RewindComp->EvaluateLagCompensatedParry(FVector(-1.f, 0.f, 0.f), 0.11f, 10.30f));', 'added'],
  ['', 'added'],
  ['    // 2. Lag-switch exploit: 600ms ping clamps to 150ms -> rewinds to 10.25s (outside window)', 'added'],
  ['    TestFalse(TEXT("600ms spoofed ping clamped at 150ms"), RewindComp->EvaluateLagCompensatedParry(FVector(-1.f, 0.f, 0.f), 0.60f, 10.40f));', 'added'],
  ['', 'added'],
  ['    // 3. Rear-flank attack: dot product is -1.0 (< 0.50 frontal cone threshold)', 'added'],
  ['    TestFalse(TEXT("Rear-flank attack bypasses frontal parry"), RewindComp->EvaluateLagCompensatedParry(FVector(1.f, 0.f, 0.f), 0.08f, 10.15f));', 'added'],
  ['', 'added'],
  ['    return true;', 'added'],
  ['}', 'added'],
]);

const TOTAL_ADDITIONS =
  headerLines.filter((l) => l.change === 'added').length +
  cppLines.filter((l) => l.change === 'added').length +
  testLines.filter((l) => l.change === 'added').length;
const TOTAL_DELETIONS =
  headerLines.filter((l) => l.change === 'removed').length +
  cppLines.filter((l) => l.change === 'removed').length +
  testLines.filter((l) => l.change === 'removed').length;

export const SAMPLE_UNREAL_CL: ClarityDocument = {
  schemaVersion: '1.0',
  id: 'unreal-gas-parry-window-cl-63104',
  title: 'Fix Missed High-Latency Parries with Predicted GameplayTag Windows and Server Rewind',
  summary:
    'Players on 80–150ms connections felt parries fail even when timed cleanly on screen because the server checked the parry state at packet arrival time instead of when the player pressed block. This change gates parry activation with a predicted Gameplay Ability System tag window and rewinds a bounded 150ms server history ring buffer so fair parries register without enabling lag-switch exploits.',
  createdAt: '2026-12-18T19:00:00Z',
  updatedAt: '2026-12-18T19:40:00Z',
  author: 'AI Agent + Combat Systems',
  vcs: {
    type: 'perforce',
    changelistId: 'CL #63104',
    repoName: 'Vanguard',
    branchOrStream: '//Vanguard/Main',
    commitMessage:
      '[Combat][GAS] Gate parry window via LocalPredicted GameplayTags and validate incoming melee hits against a clamped 150ms FParryHistoryRingBuffer.',
    stats: {
      filesChanged: 3,
      additions: TOTAL_ADDITIONS,
      deletions: TOTAL_DELETIONS,
    },
  },
  glossary: [
    {
      id: 'term-gas',
      term: 'Gameplay Ability System',
      aliases: ['GAS', 'UAbilitySystemComponent', 'ASC', 'UGameplayAbility'],
      definition:
        'Unreal Engine’s multiplayer combat framework that coordinates abilities, costs, cooldowns, GameplayTags, and client-side prediction keys with automatic server rollback.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-h',
        filePath: 'ParryGameplayAbility.h',
        startLine: 46,
        endLine: 55,
        label: 'ParryGameplayAbility.h:46-55',
      },
    },
    {
      id: 'term-gameplay-tag',
      term: 'GameplayTag',
      aliases: ['GameplayTags', 'FGameplayTag', 'ParryActiveTag', 'ParryCooldownTag', 'StaggeredTag'],
      definition:
        'A hierarchical, lightweight combat state label (such as State.Combat.ParryActive or State.Combat.Staggered) checked by abilities and effects to gate activation or interrupt actions.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 27,
        endLine: 29,
        label: 'ParryGameplayAbility.cpp:27-29',
      },
    },
    {
      id: 'term-prediction-key',
      term: 'FPredictionKey',
      aliases: ['PredictionKey', 'PredictionKeyId', 'LocalPredicted'],
      definition:
        'A unique per-activation token generated by the client and sent to the server so predicted tags, effects, and animations can be confirmed or cleanly rolled back as one unit.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 45,
        endLine: 52,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-2',
        label: 'ParryGameplayAbility.cpp:45-52',
      },
    },
    {
      id: 'term-scoped-prediction-window',
      term: 'FScopedPredictionWindow',
      aliases: ['PredictionWindow'],
      definition:
        'An RAII guard that binds every GameplayTag and GameplayEffect applied within its scope to the active FPredictionKey so Unreal can revert them automatically on server rejection.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 45,
        endLine: 46,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-2',
        label: 'ParryGameplayAbility.cpp:45-46',
      },
    },
    {
      id: 'term-parry-ring-buffer',
      term: 'FParryHistoryRingBuffer',
      aliases: ['FParryWindowSnapshot', 'ParryHistory', 'TStaticArray', 'RingBuffer'],
      definition:
        'A fixed 16-slot circular array stored directly inside UParryRewindComponent that records recent parry start/end timestamps and facing vectors with zero heap allocations.',
      category: 'Lag Compensation',
      conceptId: 'concept-rewind-ringbuffer',
      anchor: {
        fileId: 'file-parry-ability-h',
        filePath: 'ParryGameplayAbility.h',
        startLine: 18,
        endLine: 26,
        label: 'ParryGameplayAbility.h:18-26',
      },
    },
    {
      id: 'term-server-rewind',
      term: 'Server Rewind',
      aliases: ['EvaluateLagCompensatedParry', 'RewoundHitTime', 'MaxRewindSeconds', 'ClampedRewind'],
      definition:
        'Authoritative server hit validation that subtracts the defender’s clamped latency (at most 150ms) from current server time to check whether a parry window was open when the player pressed block.',
      category: 'Lag Compensation',
      conceptId: 'concept-rewind-ringbuffer',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 71,
        endLine: 80,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-7',
        label: 'ParryGameplayAbility.cpp:71-80',
      },
    },
    {
      id: 'term-net-quantize-normal',
      term: 'FVector_NetQuantizeNormal',
      aliases: ['FacingNormal'],
      definition:
        'A compact unit-length vector type storing each axis as 16 fixed-point bits (48 bits total) to preserve the defender’s 2D facing direction without full 96-bit float overhead.',
      category: 'Lag Compensation',
      conceptId: 'concept-rewind-ringbuffer',
      anchor: {
        fileId: 'file-parry-ability-h',
        filePath: 'ParryGameplayAbility.h',
        startLine: 13,
        endLine: 13,
        label: 'ParryGameplayAbility.h:13',
      },
    },
    {
      id: 'term-frontal-arc',
      term: 'MinParryArcCos',
      aliases: ['FacingDot', 'DotProduct', 'IncomingAttackDir', 'AttackDir2D'],
      definition:
        'The cosine threshold (0.50f = 60° half-angle, 120° total frontal cone) compared against the 2D dot product of the defender’s facing normal and the reversed attack vector to stop rear-flank parries.',
      category: 'Combat Math',
      conceptId: 'concept-rewind-ringbuffer',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 77,
        endLine: 79,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-7',
        label: 'ParryGameplayAbility.cpp:77-79',
      },
    },
    {
      id: 'term-wait-delay',
      term: 'UAbilityTask_WaitDelay',
      aliases: ['WaitDelay', 'OnParryWindowExpired'],
      definition:
        'An asynchronous GAS ability task that fires a callback after ParryWindowSeconds (0.22s) and automatically cleans itself up if the ability is cancelled early.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 55,
        endLine: 57,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-5',
        label: 'ParryGameplayAbility.cpp:55-57',
      },
    },
    {
      id: 'term-commit-ability',
      term: 'CommitAbility',
      aliases: ['CanActivateAbility', 'ActivateAbility', 'EndAbility', 'ActiveParryEffectHandle'],
      definition:
        'The GAS lifecycle entry points that validate tags before activation, atomically pay stamina/cooldown costs, and tear down tags and active effects when the parry ends or is cancelled.',
      category: 'Unreal GAS',
      conceptId: 'concept-gas-prediction',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 41,
        endLine: 46,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-2',
        label: 'ParryGameplayAbility.cpp:41-46',
      },
    },
    {
      id: 'term-server-end-time',
      term: 'ServerEndTime',
      aliases: ['ServerStartTime', 'RecordParryWindow', 'PushSnapshot', 'FindActiveAtTime', 'bWasCancelled'],
      definition:
        'The closing server timestamp stored on each FParryWindowSnapshot—if an ability is cancelled early by a stagger, failing to truncate this timestamp leaves a stale window open in the ring buffer.',
      category: 'Lag Compensation',
      conceptId: 'concept-rewind-ringbuffer',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 60,
        endLine: 69,
        traceId: 'trace-correction-replay',
        stepId: 'step-err-4',
        label: 'ParryGameplayAbility.cpp:60-69',
      },
    },
  ],
  files: [
    {
      id: 'file-parry-ability-h',
      path: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.h',
      language: 'cpp',
      category: 'wiring',
      status: 'modified',
      summary:
        'Declares FParryWindowSnapshot, the 16-slot FParryHistoryRingBuffer, UParryRewindComponent, and tag-gated UParryGameplayAbility overrides.',
      additions: headerLines.filter((l) => l.change === 'added').length,
      deletions: headerLines.filter((l) => l.change === 'removed').length,
      lines: headerLines,
    },
    {
      id: 'file-parry-ability-cpp',
      path: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.cpp',
      language: 'cpp',
      category: 'core',
      status: 'modified',
      summary:
        'Implements predicted GameplayTag gating, zero-alloc ring buffer recording, clamped 150ms server rewind with 120-degree frontal arc check, and EndAbility cleanup.',
      additions: cppLines.filter((l) => l.change === 'added').length,
      deletions: cppLines.filter((l) => l.change === 'removed').length,
      lines: cppLines,
    },
    {
      id: 'file-parry-test-cpp',
      path: '//Vanguard/Main/Source/Vanguard/Tests/ParryRewindAutomationTest.cpp',
      language: 'cpp',
      category: 'test',
      status: 'added',
      summary:
        'Adds automated Unreal test coverage for 110ms frontal parry success, 600ms lag-switch clamp rejection, and rear-flank bypass.',
      additions: testLines.filter((l) => l.change === 'added').length,
      deletions: testLines.filter((l) => l.change === 'removed').length,
      lines: testLines,
    },
  ],
  conceptProposals: [
    {
      id: 'prop-tag-gating',
      title: 'GameplayTag Activation Gating & Stagger Cancellation Races',
      category: 'Unreal GAS',
      difficulty: 'intermediate',
      relevance:
        'CL overrides CanActivateAbility() at ParryGameplayAbility.cpp:32 to block overlapping parries or staggered activations, and relies on EndAbility() cleanup when interrupted.',
      touchedSymbols: ['UParryGameplayAbility::CanActivateAbility', 'ParryActiveTag', 'StaggeredTag'],
      status: 'pending',
    },
    {
      id: 'prop-prediction-keys',
      title: 'GAS FPredictionKey Lifecycle vs. Replicated Combat Booleans',
      category: 'Unreal GAS',
      difficulty: 'foundational',
      relevance:
        'Explains why FScopedPredictionWindow lets the client enter the parry stance with zero input lag while giving the server deterministic rollback authority.',
      touchedSymbols: ['FScopedPredictionWindow', 'CommitAbility', 'LocalPredicted'],
      status: 'pending',
    },
    {
      id: 'prop-frontal-arc',
      title: '2D Frontal Cone Validation (DotProduct) & Lag-Switch Clamping',
      category: 'Lag Compensation',
      difficulty: 'deep-dive',
      relevance:
        'Clarifies how EvaluateLagCompensatedParry() pairs a 150ms rewind cap with a 120-degree facing check so defenders cannot parry backstabs or abuse artificial packet delay.',
      touchedSymbols: ['UParryRewindComponent::EvaluateLagCompensatedParry', 'MaxRewindSeconds', 'MinParryArcCos'],
      status: 'pending',
    },
  ],
  concepts: [
    {
      id: 'concept-gas-prediction',
      title: 'GAS Prediction Keys, Tag-Gated Windows & Server Authority',
      category: 'Unreal GAS',
      difficulty: 'foundational',
      tldr: 'Under LocalPredicted execution, the client immediately checks GameplayTags, opens an FScopedPredictionWindow, and starts the parry stance with zero input delay. The server validates the same FPredictionKey upon arrival, confirming the window or rolling back the predicted tag if the player was already staggered.',
      whyItMattersHere:
        'Previously, a plain replicated boolean (bIsParryingLegacyFlag) forced players to wait a full network round-trip before the parry stance registered, making 220ms parries feel unresponsive above 80ms ping. Tag-gated GAS prediction gives instant local responsiveness while keeping the server authoritative over staggers and cooldowns.',
      relatedFiles: ['ParryGameplayAbility.h', 'ParryGameplayAbility.cpp'],
      relatedTraceStepIds: ['step-hp-1', 'step-hp-2', 'step-hp-3', 'step-hp-5', 'step-err-2', 'step-err-3'],
      estimatedMinutes: 6,
      blocks: [
        {
          type: 'mental-model',
          title: 'System Anatomy: Claim Tickets (FPredictionKey) & Tag Gates',
          analogy:
            'Think of FPredictionKey like a numbered coat-check ticket stamped when you press Parry. Your local client immediately raises your shield and hangs a State.Combat.ParryActive tag on that ticket so combat feels crisp. When the server receives the ticket 55ms later, it checks whether you were already staggered—if valid, it honors the ticket; if not, it tears up that ticket number and every predicted tag attached to it disappears cleanly.',
          explanation:
            'Three coordinated pieces keep client and server aligned without race conditions: CanActivateAbility() blocks re-entry if State.Combat.ParryActive, State.Combat.ParryCooldown, or State.Combat.Staggered is already present; FScopedPredictionWindow scopes local tag application to the current FPredictionKey; and UAbilityTask_WaitDelay automatically expires the 0.22s window and calls EndAbility().',
          keyInsight:
            'Never mutate raw combat booleans directly on button press—routing the parry window through LocalPredicted GameplayTags and FScopedPredictionWindow guarantees automatic rollback when a server-side stagger beats the client’s input.',
        },
        {
          type: 'interactive-flow',
          title: 'Predicted Parry Activation & Server Rollback Cycle',
          caption:
            'Step through the 4 stages to see how the Autonomous Client, GAS Prediction RPC, and Authoritative Server coordinate a 220ms parry window.',
          lanes: ['Autonomous Client', 'GAS Prediction RPC', 'Authoritative Server'],
          stages: [
            {
              id: 'stage-1',
              label: '1. Local Tag Gate & Predict',
              laneIndex: 0,
              summary:
                'CanActivateAbility() confirms no ParryActive, ParryCooldown, or Staggered tag is present. CommitAbility() pays stamina, FScopedPredictionWindow opens, and State.Combat.ParryActive is applied locally.',
              stateBadge: 'Key #42 · ParryActive=ON',
              transitionLabel: 'Activate RPC',
              highlight: 'normal',
            },
            {
              id: 'stage-2',
              label: '2. Transmit Prediction Key',
              laneIndex: 1,
              summary:
                'GAS sends ServerTryActivateAbility carrying FPredictionKey #42 over the actor channel while the client immediately plays the parry montage and starts the 0.22s WaitDelay task.',
              stateBadge: 'RPC + Key #42 (55ms one-way)',
              transitionLabel: 'Server Validate',
              highlight: 'normal',
            },
            {
              id: 'stage-3',
              label: '3. Authoritative Snapshot & Window',
              laneIndex: 2,
              summary:
                'Server passes CanActivateAbility(), runs CommitAbility(), records FParryWindowSnapshot into FParryHistoryRingBuffer, and replicates the parry montage to nearby observers.',
              stateBadge: 'Snapshot [10.00s..10.22s]',
              transitionLabel: 'Reject / Rollback',
              highlight: 'success',
            },
            {
              id: 'stage-4',
              label: '4. Stagger Interrupt & Rollback',
              laneIndex: 0,
              summary:
                'If the server applied State.Combat.Staggered before Key #42 arrived, server rejects the key and GAS rolls back the client’s predicted ParryActive tag and EndAbility() tears down active handles.',
              stateBadge: 'Key #42 Rejected → Rollback',
              highlight: 'warning',
            },
          ],
        },
        {
          type: 'mermaid',
          title: 'End-to-End Predicted Parry & Rollback Sequence',
          caption:
            'How a single parry press travels from client input through GAS prediction keys into server history and observer replication in CL #63104.',
          chart: `sequenceDiagram
    autonumber
    participant C as Local Client (Autonomous)
    participant G as GAS Prediction RPC
    participant S as Server (Authority)
    participant O as Remote Observers

    C->>C: CanActivateAbility() checks ParryActive / Cooldown / Staggered
    C->>C: CommitAbility() + FScopedPredictionWindow(Key #42)
    C->>C: AddLooseGameplayTag(ParryActiveTag) + WaitDelay(0.22s)
    C->>G: ServerTryActivateAbility(Key #42)
    G-->>S: Arrives after one-way latency (~55ms)
    alt Character not staggered on Server
        S->>S: CommitAbility() + RecordParryWindow(10.00s..10.22s)
        S-->>O: Replicate Parry Montage & Cue
        S-->>C: Confirm FPredictionKey #42
    else Server already applied State.Combat.Staggered
        S-->>C: Reject FPredictionKey #42
        C->>C: Roll back ParryActiveTag & EndAbility(bWasCancelled=true)
    end`,
        },
        {
          type: 'code-example',
          title: 'The GAS Lifecycle Pair: ActivateAbility() Predict ↔ EndAbility() Cleanup',
          language: 'cpp',
          caption:
            'Applying State.Combat.ParryActive inside FScopedPredictionWindow (top) pairs with deterministic tag/effect cleanup inside EndAbility() (bottom).',
          code: `void UParryGameplayAbility::ActivateAbility(
    const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo,
    const FGameplayAbilityActivationInfo ActivationInfo, const FGameplayEventData* TriggerEventData)
{
    if (!CommitAbility(Handle, ActorInfo, ActivationInfo)) { EndAbility(Handle, ActorInfo, ActivationInfo, true, true); return; }
    UAbilitySystemComponent* ASC = ActorInfo->AbilitySystemComponent.Get();
    FScopedPredictionWindow PredictionWindow(ASC, ActivationInfo.GetActivationPredictionKey());
    ASC->AddLooseGameplayTag(ParryActiveTag);
}

void UParryGameplayAbility::EndAbility(
    const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo,
    const FGameplayAbilityActivationInfo ActivationInfo, bool bReplicateEndAbility, bool bWasCancelled)
{
    if (UAbilitySystemComponent* ASC = ActorInfo ? ActorInfo->AbilitySystemComponent.Get() : nullptr)
    {
        ASC->RemoveLooseGameplayTag(ParryActiveTag);
        if (ActiveParryEffectHandle.IsValid()) { ASC->RemoveActiveGameplayEffect(ActiveParryEffectHandle); }
    }
    Super::EndAbility(Handle, ActorInfo, ActivationInfo, bReplicateEndAbility, bWasCancelled);
}`,
          highlightLines: [7, 8, 17, 18],
          callouts: [
            {
              line: 7,
              text: 'Binds local tag changes to ActivationPredictionKey so rejected activations roll back cleanly.',
              tone: 'info',
            },
            {
              line: 17,
              text: 'Always removes ParryActiveTag on both natural expiration and stagger cancellation.',
              tone: 'positive',
            },
          ],
          anchor: {
            fileId: 'file-parry-ability-cpp',
            filePath: 'ParryGameplayAbility.cpp',
            startLine: 41,
            endLine: 46,
            traceId: 'trace-happy-path',
            stepId: 'step-hp-2',
            label: 'ParryGameplayAbility.cpp:41-46',
          },
        },
        {
          type: 'callout',
          variant: 'check',
          title: 'Quick Check: Why open FScopedPredictionWindow before applying ParryActiveTag?',
          body: 'Before revealing the answer, think: what breaks if we apply `ParryActiveTag` directly without `FScopedPredictionWindow` when the player is staggered on the server 20ms earlier?',
          answer:
            'Without an FScopedPredictionWindow tying the local state change to the active FPredictionKey, a server rejection cannot automatically reconcile the client’s predicted state—leaving the client stuck visually in a parry stance or fighting stale tag mismatches until manual cleanup.',
          anchor: {
            fileId: 'file-parry-ability-cpp',
            filePath: 'ParryGameplayAbility.cpp',
            startLine: 45,
            endLine: 46,
            traceId: 'trace-correction-replay',
            stepId: 'step-err-2',
            label: 'ParryGameplayAbility.cpp:45-46',
          },
        },
      ],
    },
    {
      id: 'concept-rewind-ringbuffer',
      title: 'Bounded Server Rewind, Fixed Ring Buffers & Anti-Cheat Clamping',
      category: 'Lag Compensation',
      difficulty: 'intermediate',
      tldr: 'Each parry stores a timestamped FParryWindowSnapshot in a 16-slot TStaticArray ring buffer (zero heap allocations). When a melee hit lands on the server, EvaluateLagCompensatedParry() subtracts the defender’s latency—strictly clamped to MaxRewindSeconds (150ms)—and verifies a 120-degree frontal facing cone via 2D DotProduct.',
      whyItMattersHere:
        'Unbounded server rewind lets lag-switch cheaters freeze packets and retroactively parry attacks from half a second ago, while no rewind shrinks a 220ms parry window down to 100ms on a 120ms connection. Clamping rewind at 150ms inside a fixed ring buffer restores fair timing for normal broadband players while capping worst-case attacker-side rollback feel.',
      relatedFiles: [
        'ParryGameplayAbility.h',
        'ParryGameplayAbility.cpp',
        'ParryRewindAutomationTest.cpp',
      ],
      relatedTraceStepIds: ['step-hp-4', 'step-hp-6', 'step-hp-7', 'step-err-4'],
      prerequisites: ['concept-gas-prediction'],
      estimatedMinutes: 5,
      blocks: [
        {
          type: 'bar-chart',
          title: 'Effective Server-Accepted Parry Window Across Latency Profiles (Baseline → CL #63104)',
          subtitle:
            'Without server rewind, 120ms of network latency eats over half of the 220ms parry window; CL #63104 restores the full 220ms up to the 150ms anti-cheat clamp while capping 400ms lag-switch attempts.',
          unit: 'ms',
          baselineIndex: 0,
          targetValue: 220,
          targetLabel: 'Design Target (220ms)',
          higherIsBetter: true,
          showDelta: true,
          items: [
            {
              label: 'Old Arrival-Time Check (120ms Ping)',
              value: 100,
              detail: '220ms design window minus 120ms arrival lag leaves only 100ms usable on server',
              tone: 'rose',
              segments: [{ label: 'Uncompensated Window', value: 100, tone: 'rose' }],
            },
            {
              label: 'CL #63104 Bounded Rewind (120ms Ping)',
              value: 220,
              detail: '100ms live overlap + 120ms clamped server rewind restores the full 220ms parry window',
              tone: 'emerald',
              segments: [
                { label: 'Live Overlap', value: 100, tone: 'sky' },
                { label: 'Rewind Recovery', value: 120, tone: 'emerald' },
              ],
            },
            {
              label: 'CL #63104 Lag-Switch Spoof (400ms Ping)',
              value: 150,
              detail: 'FMath::Clamp caps rewind at MaxRewindSeconds (150ms) so 400ms spoofed delay cannot retroactively parry',
              tone: 'amber',
              segments: [{ label: 'Clamped Rewind Cap', value: 150, tone: 'amber' }],
            },
          ],
        },
        {
          type: 'mermaid',
          title: '16-Slot FParryHistoryRingBuffer & Clamped Rewind Lookup',
          caption:
            'Every parry writes to Slots[WriteIndex] in O(1) with zero heap allocations; server melee hits rewind at most 150ms and verify frontal facing.',
          chart: `flowchart LR
    subgraph Ring["FParryHistoryRingBuffer (TStaticArray, 16 Slots)"]
        S0["Slot 0: [8.40s..8.62s]"]
        S1["Slot 1: [10.00s..10.22s] Facing=(1,0,0)"]
        S2["Slot 2..15: Prior Windows"]
    end
    subgraph Hit["Incoming Server Melee Hit (T = 10.30s)"]
        Ping["ClientPing = 110ms"]
        Clamp["FMath::Clamp(0.11s, 0.0s, 0.15s) = 0.11s"]
        Rewind["RewoundHitTime = 10.30s - 0.11s = 10.19s"]
    end
    subgraph Check["Authoritative Verification"]
        Find["FindActiveAtTime(10.19s) → Match Slot 1"]
        Dot["DotProduct(FacingNormal, -AttackDir2D) >= 0.50"]
        Result["Parry Confirmed → Trigger Riposte"]
    end
    Ping --> Clamp --> Rewind --> Find
    S1 --> Find
    Find --> Dot --> Result`,
        },
        {
          type: 'comparison',
          title: 'Old Server-Arrival Boolean vs. New GAS Tag + Clamped Rewind',
          leftLabel: 'Old: Server-Time bIsParryingLegacyFlag',
          rightLabel: 'New: GAS Tag + Clamped Ring Buffer (CL #63104)',
          leftTone: 'danger',
          rightTone: 'positive',
          rows: [
            {
              aspect: '120ms Latency Fairness',
              left: '220ms window shrinks to ~100ms → frequent "I pressed block!" failures',
              right: 'Full 220ms window honored via clamped rewind lookup',
            },
            {
              aspect: 'Lag-Switch Protection',
              left: 'Immune, because no rewind exists',
              right: 'Hard-capped at MaxRewindSeconds (0.15f) via FMath::Clamp',
            },
            {
              aspect: 'Per-Parry Heap Allocations',
              left: '0 bytes, single replicated bool',
              right: '0 bytes — fixed TStaticArray<FParryWindowSnapshot, 16>',
            },
            {
              aspect: 'Directional Integrity',
              left: 'Boolean checked without facing direction (360-degree block bug)',
              right: '120-degree frontal cone enforced via 2D DotProduct >= 0.50f',
            },
            {
              aspect: 'Cancel / Stagger Invariant',
              left: 'Cleared boolean immediately on stagger',
              right: 'Must truncate latest ServerEndTime when bWasCancelled is true',
            },
          ],
        },
        {
          type: 'code-example',
          title: 'Clamped Rewind & Frontal Cone Check in EvaluateLagCompensatedParry()',
          language: 'cpp',
          caption:
            'Clamping client latency before subtracting from CurrentServerTime blocks lag-switch exploits while preserving fair 120-degree frontal parries.',
          code: `bool UParryRewindComponent::EvaluateLagCompensatedParry(
    const FVector& IncomingAttackDir, float ClientPingSeconds, float CurrentServerTime) const
{
    const float ClampedRewind = FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds);
    const float RewoundHitTime = CurrentServerTime - ClampedRewind;
    const FParryWindowSnapshot* Match = ParryHistory.FindActiveAtTime(RewoundHitTime);
    if (!Match) { return false; }
    const FVector AttackDir2D = IncomingAttackDir.GetSafeNormal2D();
    const float FacingDot = FVector::DotProduct(Match->FacingNormal, -AttackDir2D);
    return FacingDot >= MinParryArcCos;
}`,
          highlightLines: [4, 5, 9],
          callouts: [
            {
              line: 4,
              text: 'Hard anti-cheat ceiling: never rewinds past MaxRewindSeconds (0.15s) or into the future (< 0s).',
              tone: 'warning',
            },
            {
              line: 9,
              text: 'Negates AttackDir2D so head-on strikes yield DotProduct = +1.0 and rear strikes yield -1.0.',
              tone: 'positive',
            },
          ],
          pinpointCheck: {
            prompt:
              'Click the exact line that stops a lag-switched client from rewinding the server clock past 150ms.',
            targetLines: [4],
            explanation:
              'Line 4 (`const float ClampedRewind = FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds);`) bounds client ping to `[0.f, 0.15f]` before `RewoundHitTime` is computed on line 5.',
            hint: 'Look at the first statement inside `EvaluateLagCompensatedParry()` before `RewoundHitTime` is subtracted.',
          },
          anchor: {
            fileId: 'file-parry-ability-cpp',
            filePath: 'ParryGameplayAbility.cpp',
            startLine: 71,
            endLine: 80,
            traceId: 'trace-happy-path',
            stepId: 'step-hp-7',
            label: 'ParryGameplayAbility.cpp:71-80',
          },
        },
        {
          type: 'callout',
          variant: 'check',
          title: 'Quick Check: Why cap rewind at 150ms AND store snapshots in TStaticArray<..., 16>?',
          body: 'Before revealing the answer, pick the statement that accurately describes both the latency clamp and the ring buffer design in `UParryRewindComponent`.',
          checkKind: 'mcq',
          hint: 'Consider what happens on a 600ms lag-switch spike and what memory cost occurs during a 64-player melee skirmish.',
          options: [
            {
              id: 'opt-rewind-1',
              label:
                'Clamping at 0.15f blocks retroactive lag-switch parries while TStaticArray<..., 16> keeps history lookup O(1) with zero heap allocations',
              isCorrect: true,
              explanation:
                'Correct: `FMath::Clamp` caps maximum rewind at 150ms regardless of spoofed ping, and the fixed 16-slot `TStaticArray` avoids per-parry dynamic memory allocations.',
            },
            {
              id: 'opt-rewind-2',
              label:
                'Clamping at 0.15f forces all players to have 150ms ping, and TStaticArray dynamically grows past 16 slots when full',
              isCorrect: false,
              explanation:
                'Clamping only caps pings above 150ms (a 40ms player still rewinds 40ms), and `TStaticArray` is fixed-size—`WriteIndex = (WriteIndex + 1) % Capacity` overwrites the oldest slot.',
            },
            {
              id: 'opt-rewind-3',
              label:
                'TStaticArray replicates all 16 snapshots to every simulated proxy every tick so clients can verify parries locally',
              isCorrect: false,
              explanation:
                '`ParryHistory` is private server-side lookup state; it is never replicated over the wire.',
            },
            {
              id: 'opt-rewind-4',
              label:
                'MaxRewindSeconds extends ParryWindowSeconds from 220ms to 370ms even for zero-latency LAN players',
              isCorrect: false,
              explanation:
                'On a 0ms LAN connection, `ClampedRewind` is `0.f`, so `RewoundHitTime == CurrentServerTime` and the window stays strictly 220ms.',
            },
          ],
          answer:
            'Clamping `ClientPingSeconds` to `0.15f` stops high-ping/lag-switch clients from retroactively parrying old hits, while `TStaticArray<FParryWindowSnapshot, 16>` wraps in-place with zero heap allocations during combat.',
          anchor: {
            fileId: 'file-parry-ability-cpp',
            filePath: 'ParryGameplayAbility.cpp',
            startLine: 71,
            endLine: 80,
            traceId: 'trace-happy-path',
            stepId: 'step-hp-7',
            label: 'ParryGameplayAbility.cpp:71-80',
          },
        },
      ],
    },
  ],
  traces: [
    {
      id: 'trace-happy-path',
      title: 'Happy Path: Predicted Parry → Rewind Match → Riposte Grant',
      badge: '8 Steps · Normal Flow',
      description:
        'Follow a defender pressing Parry on a 110ms connection: GameplayTag gating, LocalPredicted activation, ring-buffer snapshotting, clamped server rewind, and 120-degree frontal arc confirmation.',
      steps: [
        {
          id: 'step-hp-1',
          title: 'Validate GameplayTag Gates in CanActivateAbility',
          phase: 'Tag Gate',
          fileId: 'file-parry-ability-cpp',
          startLine: 32,
          endLine: 39,
          narrative:
            'When the player presses Block/Parry, GAS invokes CanActivateAbility(). We query the AbilitySystemComponent to confirm none of State.Combat.ParryActive, State.Combat.ParryCooldown, or State.Combat.Staggered are currently active.',
          whyThisMatters:
            'Gating on authoritative GameplayTags stops parry spamming and prevents activating a parry while staggered—running identically on both client prediction and server validation.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::CanActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 37,
              module: 'Vanguard',
            },
            {
              fn: 'UAbilitySystemComponent::TryActivateAbility',
              fileId: 'file-parry-ability-h',
              fileName: 'ParryGameplayAbility.h',
              line: 53,
              module: 'GameplayAbilities',
            },
          ],
          watches: [
            { name: 'HasTag(ParryActiveTag)', value: 'false', type: 'bool', scope: 'member' },
            { name: 'HasTag(ParryCooldownTag)', value: 'false', type: 'bool', scope: 'member' },
            { name: 'HasTag(StaggeredTag)', value: 'false', type: 'bool', scope: 'member' },
            { name: 'return value', value: 'true (allowed)', type: 'bool', changed: true, scope: 'local' },
          ],
          inlineAnnotations: [
            { line: 37, label: 'Blocks re-entry, cooldown, and staggered activations', tone: 'info' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-hp-2',
          title: 'Commit Cooldown & Open FScopedPredictionWindow',
          phase: 'Client Predict',
          fileId: 'file-parry-ability-cpp',
          startLine: 41,
          endLine: 46,
          narrative:
            'ActivateAbility() calls CommitAbility() to spend stamina/cooldown atomically, then constructs FScopedPredictionWindow bound to ActivationInfo.GetActivationPredictionKey() (Key #42).',
          whyThisMatters:
            'Every tag or effect applied inside this scope is linked to Key #42 so Unreal can roll back the local stance cleanly if the server rejects activation.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::ActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 45,
              module: 'Vanguard',
            },
            {
              fn: 'UAbilitySystemComponent::InternalTryActivateAbility',
              fileId: 'file-parry-ability-h',
              fileName: 'ParryGameplayAbility.h',
              line: 54,
              module: 'GameplayAbilities',
            },
          ],
          watches: [
            { name: 'CommitAbility()', value: 'true (stamina & cooldown paid)', type: 'bool', changed: true, scope: 'local' },
            { name: 'ActivationPredictionKey.Current', value: '42', previousValue: '0', type: 'int16', changed: true, scope: 'net' },
          ],
          inlineAnnotations: [
            { line: 45, label: 'Scopes predicted state to Key #42', tone: 'net' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-hp-3',
          title: 'Apply Predicted State.Combat.ParryActive Tag',
          phase: 'Tag Apply',
          fileId: 'file-parry-ability-cpp',
          startLine: 45,
          endLine: 48,
          narrative:
            'Inside the prediction window, ASC->AddLooseGameplayTag(ParryActiveTag) marks the defender in an active parry state immediately on the local client with zero round-trip wait.',
          whyThisMatters:
            'Animation blueprints and gameplay cues read State.Combat.ParryActive immediately, eliminating the sluggish feel of waiting for a server-replicated boolean.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::ActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 46,
              module: 'Vanguard',
            },
          ],
          watches: [
            { name: 'ASC.LooseTags', value: '[State.Combat.ParryActive]', previousValue: '[]', type: 'FGameplayTagContainer', changed: true, scope: 'member' },
            { name: 'LocalInputLatency', value: '0 ms (predicted)', type: 'string', scope: 'local' },
          ],
          inlineAnnotations: [
            { line: 46, label: 'State.Combat.ParryActive = ON', tone: 'mutated' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-hp-4',
          title: 'Push Snapshot into 16-Slot FParryHistoryRingBuffer',
          phase: 'Server Record',
          fileId: 'file-parry-ability-cpp',
          startLine: 60,
          endLine: 69,
          narrative:
            'When the server activates Key #42 at ServerTime = 10.00s, RecordParryWindow() writes ServerStartTime (10.00s), ServerEndTime (10.22s), FacingNormal (1,0,0), and PredictionKeyId (42) into Slots[WriteIndex] with modulo wrap-around.',
          whyThisMatters:
            'Storing recent windows in a fixed 16-slot TStaticArray avoids heap allocations in hot combat loops while preserving enough history for full 150ms rewind.',
          callStack: [
            {
              fn: 'UParryRewindComponent::RecordParryWindow',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 68,
              module: 'Vanguard (Server)',
            },
            {
              fn: 'UParryGameplayAbility::ActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 52,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'Snapshot.ServerStartTime', value: '10.00f', type: 'float', changed: true, scope: 'member' },
            { name: 'Snapshot.ServerEndTime', value: '10.22f', type: 'float', changed: true, scope: 'member' },
            { name: 'Snapshot.FacingNormal', value: 'NetQuantizeNormal(1, 0, 0)', type: 'FVector_NetQuantizeNormal', changed: true, scope: 'member' },
            { name: 'ParryHistory.WriteIndex', value: '1', previousValue: '0', type: 'int32', changed: true, scope: 'member' },
          ],
          inlineAnnotations: [
            { line: 64, label: 'Window spans [10.00s .. 10.22s]', tone: 'info' },
            { line: 68, label: 'O(1) circular write, 0 heap allocs', tone: 'mutated' },
          ],
          linkedConceptIds: ['concept-rewind-ringbuffer'],
        },
        {
          id: 'step-hp-5',
          title: 'Arm 0.22s UAbilityTask_WaitDelay Expiration Timer',
          phase: 'Window Timer',
          fileId: 'file-parry-ability-cpp',
          startLine: 55,
          endLine: 58,
          narrative:
            'ActivateAbility() spawns UAbilityTask_WaitDelay::WaitDelay(this, 0.22f), binds OnParryWindowExpired(), and calls ReadyForActivation() to start the timer.',
          whyThisMatters:
            'Using a GAS ability task ties timer lifetime directly to the ability—if the player dies or is staggered early, GAS cleans up the task automatically.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::ActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 57,
              module: 'Vanguard',
            },
          ],
          watches: [
            { name: 'ParryWindowSeconds', value: '0.22f', type: 'float', scope: 'member' },
            { name: 'DelayTask.State', value: 'Active', previousValue: 'Uninitialized', type: 'EGameplayTaskState', changed: true, scope: 'local' },
          ],
          inlineAnnotations: [
            { line: 56, label: 'Auto-expires tag after 220ms', tone: 'info' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-hp-6',
          title: 'Incoming Server Melee Hit Enters Rewind Lookup',
          phase: 'Hit Validate',
          fileId: 'file-parry-ability-cpp',
          startLine: 11,
          endLine: 22,
          narrative:
            'At CurrentServerTime = 10.30s, an enemy melee strike lands on our defender (whose live 10.00s..10.22s window just closed 80ms ago). After rewinding by the defender’s 110ms ping to 10.19s, FindActiveAtTime() scans the 16-slot ring buffer and matches Slot 0.',
          whyThisMatters:
            'Under the old arrival-time check at 10.30s, this parry would have failed despite the defender timing it cleanly on screen.',
          callStack: [
            {
              fn: 'FParryHistoryRingBuffer::FindActiveAtTime',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 16,
              module: 'Vanguard (Server)',
            },
            {
              fn: 'UParryRewindComponent::EvaluateLagCompensatedParry',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 75,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'CurrentServerTime', value: '10.30f', type: 'float', scope: 'local' },
            { name: 'RewoundHitTime', value: '10.19f', previousValue: '10.30f', type: 'float', changed: true, scope: 'local' },
            { name: 'Match', value: '&Slots[0] ([10.00f..10.22f])', type: 'const FParryWindowSnapshot*', changed: true, scope: 'local' },
          ],
          inlineAnnotations: [
            { line: 16, label: '10.19s ∈ [10.00s, 10.22s] → Match', tone: 'mutated' },
          ],
          checkPrompt: {
            kind: 'mcq',
            question:
              'A melee hit arrives on the server at 10.40s against a player with a 600ms lag-switch spike (MaxRewindSeconds = 0.15f). What RewoundHitTime does EvaluateLagCompensatedParry() query?',
            expectedAnswer:
              '10.25s — ClientPingSeconds (0.60f) is clamped to MaxRewindSeconds (0.15f), so 10.40s - 0.15s = 10.25s (outside the [10.00s, 10.22s] parry window).',
            hint: 'Subtract the clamped value of ClientPingSeconds (capped at 0.15f) from CurrentServerTime (10.40s).',
            options: [
              {
                id: 'opt-step6-1025',
                label: '10.25s (0.60s ping clamped to 0.15s → 10.40s - 0.15s, rejecting the spoofed parry)',
                isCorrect: true,
                explanation:
                  'Correct: `FMath::Clamp(0.60f, 0.f, 0.15f)` yields `0.15f`, giving `RewoundHitTime = 10.25f`, which misses `[10.00f, 10.22f]`.',
              },
              {
                id: 'opt-step6-980',
                label: '9.80s (full 0.60s subtracted directly from 10.40s)',
                isCorrect: false,
                explanation:
                  'Unclamped subtraction would allow lag-switch exploits; `ClampedRewind` caps subtraction at `MaxRewindSeconds` (0.15s).',
              },
              {
                id: 'opt-step6-1040',
                label: '10.40s (pings above 150ms disable server rewind completely)',
                isCorrect: false,
                explanation:
                  'High-ping players still receive up to the 150ms cap rather than 0ms; they simply cannot exceed `MaxRewindSeconds`.',
              },
              {
                id: 'opt-step6-1022',
                label: '10.22s (clamped directly to the latest snapshot’s ServerEndTime)',
                isCorrect: false,
                explanation:
                  'Clamping to `ServerEndTime` would make every late hit automatically succeed! Rewind only clamps the latency offset.',
              },
            ],
          },
          linkedConceptIds: ['concept-rewind-ringbuffer'],
        },
        {
          id: 'step-hp-7',
          title: 'Clamp Ping & Verify 120° Frontal Arc in EvaluateLagCompensatedParry',
          phase: 'Server Verify',
          fileId: 'file-parry-ability-cpp',
          startLine: 71,
          endLine: 80,
          narrative:
            'EvaluateLagCompensatedParry() clamps ClientPingSeconds to [0.f, MaxRewindSeconds], finds the matching snapshot, and computes DotProduct(Match->FacingNormal, -AttackDir2D). A head-on strike (-1, 0, 0) against FacingNormal (1, 0, 0) gives FacingDot = 1.00f >= 0.50f → Parry confirmed.',
          whyThisMatters:
            'Combining the 150ms latency clamp with the 120-degree frontal arc prevents both lag-switch abuse and 360-degree backstab parries in one deterministic check.',
          callStack: [
            {
              fn: 'UParryRewindComponent::EvaluateLagCompensatedParry',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 73,
              module: 'Vanguard (Server)',
            },
            {
              fn: 'AVanguardCombatCharacter::ResolveIncomingMeleeHit',
              fileId: 'file-parry-ability-h',
              fileName: 'ParryGameplayAbility.h',
              line: 34,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'ClampedRewind', value: '0.11f (<= 0.15f cap)', type: 'float', changed: true, scope: 'local' },
            { name: 'FacingDot', value: '1.00f (>= 0.50f)', type: 'float', changed: true, scope: 'local' },
            { name: 'return value', value: 'true (Parry Confirmed)', type: 'bool', changed: true, scope: 'net' },
          ],
          inlineAnnotations: [
            { line: 73, label: 'Anti-cheat clamp: caps rewind at 150ms', tone: 'warning' },
            { line: 78, label: 'FacingDot = +1.0 (head-on frontal strike)', tone: 'mutated' },
          ],
          checkPrompt: {
            kind: 'code-pinpoint',
            question:
              'Pinpoint the exact line in EvaluateLagCompensatedParry() that prevents a lag-switched client from rewinding past 150ms.',
            expectedAnswer:
              'Line 73 clamps `ClientPingSeconds` via `FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds)`, bounding server rewind to at most 0.15 seconds.',
            hint: 'Inspect lines 72–75 at the top of EvaluateLagCompensatedParry() for a defensive clamp.',
            pinpoint: {
              fileId: 'file-parry-ability-cpp',
              targetLines: [73],
              tolerance: 0,
            },
          },
          branches: [
            {
              id: 'branch-stagger-cancel',
              label: 'What if Server staggers defender mid-parry?',
              condition: 'State.Combat.Staggered applied before hit or activation',
              targetTraceId: 'trace-correction-replay',
              targetStepId: 'step-err-1',
              tone: 'warning',
            },
          ],
          linkedConceptIds: ['concept-rewind-ringbuffer'],
          linkedQaIds: ['qa-1'],
        },
        {
          id: 'step-hp-8',
          title: 'Expire Parry Window & Clean Up Tag in EndAbility',
          phase: 'Window Cleanup',
          fileId: 'file-parry-ability-cpp',
          startLine: 82,
          endLine: 95,
          narrative:
            'Once the 0.22s WaitDelay completes, OnParryWindowExpired() invokes EndAbility(). The legacy boolean is gone; EndAbility() removes State.Combat.ParryActive and clears any ActiveParryEffectHandle cleanly.',
          whyThisMatters:
            'Symmetric tag removal keeps CanActivateAbility() ready as soon as State.Combat.ParryCooldown finishes, preventing stuck-block states.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::EndAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 91,
              module: 'Vanguard',
            },
            {
              fn: 'UParryGameplayAbility::OnParryWindowExpired',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 84,
              module: 'Vanguard',
            },
          ],
          watches: [
            { name: 'ASC.LooseTags', value: '[State.Combat.ParryCooldown]', previousValue: '[State.Combat.ParryActive, State.Combat.ParryCooldown]', type: 'FGameplayTagContainer', changed: true, scope: 'member' },
            { name: 'bWasCancelled', value: 'false (natural expiry)', type: 'bool', scope: 'local' },
          ],
          inlineAnnotations: [
            { line: 91, label: 'State.Combat.ParryActive removed', tone: 'mutated' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
      ],
    },
    {
      id: 'trace-correction-replay',
      title: 'Edge Case: Stagger Interrupt & Prediction Rollback',
      badge: '4 Steps · Cancel & Race Audit',
      description:
        'What happens when an enemy stagger hits the defender right as they press Parry—covering GAS prediction rollback and the open ring-buffer truncation bug on early cancellation.',
      steps: [
        {
          id: 'step-err-1',
          title: 'Server Applies State.Combat.Staggered Before Parry Arrives',
          phase: 'Server Race',
          fileId: 'file-parry-ability-cpp',
          startLine: 32,
          endLine: 39,
          narrative:
            'At T = 10.00s, the client predicts Parry (Key #43) locally. Meanwhile, a heavy blow already landed on the server at T = 9.98s, applying State.Combat.Staggered before Key #43 reaches the server.',
          whyThisMatters:
            'When ServerTryActivateAbility arrives, CanActivateAbility() sees StaggeredTag and immediately returns false—rejecting Key #43.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::CanActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 37,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'Server.HasTag(StaggeredTag)', value: 'true', type: 'bool', changed: true, scope: 'member' },
            { name: 'CanActivateAbility()', value: 'false (reject Key #43)', type: 'bool', changed: true, scope: 'net' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-err-2',
          title: 'Client Rolls Back Predicted Tag on Key #43 Rejection',
          phase: 'GAS Rollback',
          fileId: 'file-parry-ability-cpp',
          startLine: 41,
          endLine: 47,
          narrative:
            'GAS replicates the rejection of FPredictionKey #43 back to the client. Because ActivateAbility() wrapped AddLooseGameplayTag() inside FScopedPredictionWindow, GAS cancels the local ability and triggers EndAbility(..., bWasCancelled=true).',
          whyThisMatters:
            'The client cleanly drops out of the predicted parry stance into the replicated stagger animation instead of staying desynced.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::ActivateAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 45,
              module: 'Vanguard (Client Rollback)',
            },
          ],
          watches: [
            { name: 'PredictionKey #43', value: 'Rejected by Server', previousValue: 'Pending', type: 'FPredictionKey', changed: true, scope: 'net' },
            { name: 'Client.HasTag(ParryActiveTag)', value: 'false (rolled back)', previousValue: 'true', type: 'bool', changed: true, scope: 'member' },
          ],
          inlineAnnotations: [
            { line: 45, label: 'PredictionWindow reverts Key #43 cleanly', tone: 'mutated' },
          ],
          branches: [
            {
              id: 'branch-back-happy',
              label: 'Compare with nominal confirmed parry',
              condition: 'No StaggeredTag on Server',
              targetTraceId: 'trace-happy-path',
              targetStepId: 'step-hp-8',
              tone: 'normal',
            },
          ],
          checkPrompt: {
            question:
              'When Server rejects FPredictionKey #43 because State.Combat.Staggered was already active, how does the client undo its local parry stance?',
            expectedAnswer:
              'GAS catches the rejected prediction key tied to FScopedPredictionWindow, cancels the local ability, and runs EndAbility(bWasCancelled=true) to strip ParryActiveTag and active handles.',
            hint: 'Check how FScopedPredictionWindow on line 45 links Key #43 to the local ability lifecycle.',
          },
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-err-3',
          title: 'Mid-Window Stagger Cancels an Already-Confirmed Parry',
          phase: 'Mid-Cancel',
          fileId: 'file-parry-ability-cpp',
          startLine: 87,
          endLine: 95,
          narrative:
            'Now consider a subtler case: Key #44 succeeded at 10.00s (recording [10.00s..10.22s]), then an unblockable guard-break staggers the defender at 10.06s, calling EndAbility(..., bWasCancelled=true).',
          whyThisMatters:
            'EndAbility() removes State.Combat.ParryActive and cancels WaitDelay, so the live character stops parrying at 10.06s—but watch what remains inside ParryHistory.',
          callStack: [
            {
              fn: 'UParryGameplayAbility::EndAbility',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 91,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'bWasCancelled', value: 'true (staggered at 10.06s)', type: 'bool', changed: true, scope: 'local' },
            { name: 'ASC.HasTag(ParryActiveTag)', value: 'false (removed)', previousValue: 'true', type: 'bool', changed: true, scope: 'member' },
          ],
          inlineAnnotations: [
            { line: 91, label: 'Tag cleared, but ParryHistory snapshot untouched!', tone: 'warning' },
          ],
          linkedConceptIds: ['concept-gas-prediction'],
        },
        {
          id: 'step-err-4',
          title: 'Audit Catch: Stale ServerEndTime Persists in Ring Buffer',
          phase: 'Open Bug Check',
          fileId: 'file-parry-ability-cpp',
          startLine: 60,
          endLine: 69,
          narrative:
            'Because EndAbility() never notifies UParryRewindComponent when bWasCancelled is true, the ring buffer’s slot still claims ServerEndTime = 10.22s. A lagged hit rewinding to 10.12s can falsely register a parry after the defender was already staggered.',
          whyThisMatters:
            'Adding TruncateActiveParryWindow(GetWorld()->GetTimeSeconds(), KeyId) inside EndAbility() when bWasCancelled is true closes this 160ms phantom-parry gap before submit.',
          callStack: [
            {
              fn: 'UParryRewindComponent::RecordParryWindow',
              fileId: 'file-parry-ability-cpp',
              fileName: 'ParryGameplayAbility.cpp',
              line: 64,
              module: 'Vanguard (Server)',
            },
          ],
          watches: [
            { name: 'Snapshot.ServerEndTime', value: '10.22f (stale! should be 10.06f)', type: 'float', changed: true, scope: 'member' },
            { name: 'PhantomWindowGap', value: '160 ms exposed on cancel', type: 'string', changed: true, scope: 'net' },
          ],
          linkedQaIds: ['qa-3'],
        },
      ],
    },
  ],
  qa: [
    {
      id: 'qa-1',
      question: 'Can a player with a 500ms lag switch freeze their connection and parry attacks retroactively?',
      askedBy: 'Alex (Combat Eng)',
      role: 'reviewer',
      status: 'answered',
      pinned: true,
      tags: ['anti-cheat', 'lag-compensation'],
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 71,
        endLine: 80,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-7',
        label: 'ParryGameplayAbility.cpp:71-80',
      },
      answer: [
        'No. `EvaluateLagCompensatedParry()` clamps `ClientPingSeconds` to `[0.f, MaxRewindSeconds]` (`0.15f`) before computing `RewoundHitTime`, and enforces the 120-degree frontal cone:',
        '',
        '```cpp',
        'const float ClampedRewind = FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds);',
        'const float RewoundHitTime = CurrentServerTime - ClampedRewind;',
        '```',
        '',
        'Our automation test (`ParryRewindAutomationTest.cpp:17`) explicitly verifies that a spoofed 600ms ping is capped at 150ms and fails outside the valid window.',
      ].join('\n'),
      answerBlocks: [
        {
          type: 'code-example',
          title: 'Anti-Cheat Latency Clamp in EvaluateLagCompensatedParry()',
          language: 'cpp',
          caption: 'Caps server rewind at 150ms and rejects rear-flank hits via 2D DotProduct.',
          code: `bool UParryRewindComponent::EvaluateLagCompensatedParry(
    const FVector& IncomingAttackDir, float ClientPingSeconds, float CurrentServerTime) const
{
    const float ClampedRewind = FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds);
    const float RewoundHitTime = CurrentServerTime - ClampedRewind;
    const FParryWindowSnapshot* Match = ParryHistory.FindActiveAtTime(RewoundHitTime);
    if (!Match) { return false; }
    const FVector AttackDir2D = IncomingAttackDir.GetSafeNormal2D();
    const float FacingDot = FVector::DotProduct(Match->FacingNormal, -AttackDir2D);
    return FacingDot >= MinParryArcCos;
}`,
          highlightLines: [4, 9],
          callouts: [
            {
              line: 4,
              text: 'Rejects negative latency and caps rewind strictly at MaxRewindSeconds (0.15s).',
              tone: 'warning',
            },
            {
              line: 9,
              text: 'Requires FacingDot >= 0.50f (120-degree frontal cone) against negated incoming strike.',
              tone: 'info',
            },
          ],
          anchor: {
            fileId: 'file-parry-ability-cpp',
            filePath: 'ParryGameplayAbility.cpp',
            startLine: 71,
            endLine: 80,
            traceId: 'trace-happy-path',
            stepId: 'step-hp-7',
            label: 'ParryGameplayAbility.cpp:71-80',
          },
        },
        {
          type: 'callout',
          variant: 'check',
          title: 'Quick Check: Why clamp ClientPingSeconds at BOTH 0.f and MaxRewindSeconds?',
          body: 'What happens if `EvaluateLagCompensatedParry()` only used `FMath::Min(ClientPingSeconds, MaxRewindSeconds)` without a lower bound of `0.f`?',
          answer:
            'A negative or corrupted ping estimate would make `CurrentServerTime - ClampedRewind` look into the future instead of the past, breaking monotonic rewind invariants.',
          hint: 'Substitute `ClientPingSeconds = -0.10f` into `CurrentServerTime - ClampedRewind`.',
        },
      ],
      resolvedInRevisionId: 'rev-2',
      createdAt: '2026-12-18T19:12:00Z',
    },
    {
      id: 'qa-2',
      question: 'How do other players in the match see the parry stance if activation is client-predicted?',
      askedBy: 'Sam (Author Note)',
      role: 'author',
      status: 'answered',
      pinned: true,
      tags: ['multiplayer', 'observers'],
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 41,
        endLine: 58,
        traceId: 'trace-happy-path',
        stepId: 'step-hp-3',
        label: 'ParryGameplayAbility.cpp:41-58',
      },
      answer:
        'Only the controlling client predicts the local stance immediately. Once the server confirms the `FPredictionKey` in `ActivateAbility()`, GAS replicates the active parry cue and montage automatically to all remote observers—and skips observers entirely if the key was rejected due to a stagger.',
      resolvedInRevisionId: 'rev-3',
      createdAt: '2026-12-18T19:18:00Z',
    },
    {
      id: 'qa-3',
      question:
        'If the player is staggered 60ms into a parry, does EndAbility() truncate the active ring-buffer snapshot’s ServerEndTime?',
      askedBy: 'Jordan (Reviewer)',
      role: 'reviewer',
      status: 'unanswered',
      tags: ['bug-check', 'cancellation'],
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 87,
        endLine: 95,
        traceId: 'trace-correction-replay',
        stepId: 'step-err-3',
        label: 'ParryGameplayAbility.cpp:87-95',
      },
      createdAt: '2026-12-18T19:32:00Z',
    },
  ],
  changeMap: {
    summary:
      'Contained inside Vanguard Combat GAS ability & rewind component. Replaces replicated parry boolean with LocalPredicted GameplayTags, a fixed 16-slot server history ring buffer, and automated unit tests.',
    blastRadius: 'medium',
    subsystems: ['Gameplay Ability System (GAS)', 'Parry History Ring Buffer', 'Server Combat Hit Validation'],
    boundaries: [
      {
        id: 'bnd-input-gas',
        from: 'Player Input (Local Client)',
        to: 'UParryGameplayAbility (GAS)',
        protocol: 'LocalPredicted FPredictionKey + FScopedPredictionWindow',
        riskNote: 'Must gate on ParryActive, ParryCooldown, and Staggered tags before committing.',
        severity: 'low',
        fileIds: ['file-parry-ability-h', 'file-parry-ability-cpp'],
      },
      {
        id: 'bnd-gas-rewind',
        from: 'UParryGameplayAbility (Server)',
        to: 'UParryRewindComponent::ParryHistory',
        protocol: 'RecordParryWindow() → 16-slot TStaticArray snapshot',
        riskNote: 'Early stagger cancellation must truncate ServerEndTime or phantom windows linger.',
        severity: 'high',
        fileIds: ['file-parry-ability-h', 'file-parry-ability-cpp'],
      },
      {
        id: 'bnd-combat-validate',
        from: 'Authoritative Melee Hit Resolver',
        to: 'EvaluateLagCompensatedParry()',
        protocol: 'Clamped 150ms Rewind + 120° Frontal Arc Check',
        riskNote: 'ClientPingSeconds must remain clamped to [0.f, MaxRewindSeconds] before lookup.',
        severity: 'medium',
        fileIds: ['file-parry-ability-cpp', 'file-parry-test-cpp'],
      },
    ],
  },
  assumptions: [
    {
      id: 'asm-1',
      statement: 'CanActivateAbility() blocks overlapping parry activations while ParryActive, ParryCooldown, or Staggered tags are set.',
      category: 'state',
      severity: 'high',
      ifViolated: 'Player could stack overlapping 0.22s parry snapshots or parry while stunned.',
      guardOrMitigation: 'Enforced via ASC->HasMatchingGameplayTag checks in CanActivateAbility() (cpp:37).',
      status: 'verified',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 32,
        endLine: 39,
        stepId: 'step-hp-1',
        label: 'ParryGameplayAbility.cpp:37',
      },
    },
    {
      id: 'asm-2',
      statement:
        'EndAbility() must truncate the active FParryWindowSnapshot::ServerEndTime when bWasCancelled is true (currently missing).',
      category: 'state',
      severity: 'high',
      ifViolated:
        'A player staggered 60ms into a parry still retains a stale ServerEndTime (+160ms) in ParryHistory, letting a lagged melee hit falsely succeed as a parry.',
      guardOrMitigation:
        'TODO before submit (flagged by Reviewer Jordan): call RewindComp->TruncateActiveWindow(GetWorld()->GetTimeSeconds(), ActivationInfo.GetActivationPredictionKey().Current) when bWasCancelled is true.',
      status: 'flagged',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 87,
        endLine: 95,
        stepId: 'step-err-3',
        label: 'ParryGameplayAbility.cpp:91',
      },
    },
    {
      id: 'asm-3',
      statement: 'FParryHistoryRingBuffer performs zero heap allocations per parry across 64-player melee matches.',
      category: 'performance',
      severity: 'medium',
      ifViolated: 'Per-parry allocations in hot combat frames would trigger GC/allocator spikes.',
      guardOrMitigation: 'Backed by fixed-size TStaticArray<FParryWindowSnapshot, 16> with modulo WriteIndex (h:21, cpp:7-8).',
      status: 'verified',
      anchor: {
        fileId: 'file-parry-ability-h',
        filePath: 'ParryGameplayAbility.h',
        startLine: 18,
        endLine: 26,
        stepId: 'step-hp-4',
        label: 'ParryGameplayAbility.h:21',
      },
    },
    {
      id: 'asm-4',
      statement: 'Malicious or lag-switched clients cannot rewind parry validation past MaxRewindSeconds (150ms).',
      category: 'security',
      severity: 'high',
      ifViolated: 'Attacker hits could be retroactively parried 500ms+ after landing via packet delay.',
      guardOrMitigation:
        'Server clamps ClientPingSeconds via FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds) in EvaluateLagCompensatedParry() (cpp:73) and verifies in ParryRewindAutomationTest.cpp:17.',
      status: 'verified',
      anchor: {
        fileId: 'file-parry-ability-cpp',
        filePath: 'ParryGameplayAbility.cpp',
        startLine: 71,
        endLine: 75,
        stepId: 'step-hp-7',
        label: 'ParryGameplayAbility.cpp:73',
      },
    },
  ],
  decisions: [
    {
      id: 'dec-1',
      title: 'Bounded 150ms Server Rewind vs. Arrival-Time Check or Client-Authoritative Parry',
      context:
        'A 220ms melee parry window loses over half its duration at 120ms ping, yet trusting the client outright invites trivial auto-parry cheats.',
      chosenApproach:
        'Store server-recorded parry windows in a fixed 16-slot ring buffer and rewind hit checks by FMath::Clamp(ClientPingSeconds, 0.f, 0.15f) with a 120-degree frontal arc check.',
      rationale:
        'Restores the full 220ms parry window for typical 40–150ms broadband players while keeping final hit arbitration 100% server-authoritative and bounded.',
      alternatives: [
        {
          name: 'Pure Server-Arrival Check (Old Behavior)',
          summary: 'Check live State.Combat.ParryActive at the exact tick the melee hit arrives.',
          pros: ['Zero history storage', 'Zero attacker-side rollback feel'],
          cons: ['220ms window shrinks to 100ms at 120ms ping', 'Feels broken on cross-region matches'],
          rejectedBecause: 'Directly caused the high-latency missed-parry complaints that CL #63104 exists to solve.',
        },
        {
          name: 'Client-Authoritative Server_ClaimParry() RPC',
          summary: 'Let the defending client decide whether it parried and notify the server.',
          pros: ['Feels responsive at any ping', 'No server history buffer needed'],
          cons: ['Trivial memory-edit / auto-parry exploit', 'Allows parrying after server stagger'],
          rejectedBecause: 'Unacceptable competitive integrity hole in PvP combat.',
        },
      ],
    },
    {
      id: 'dec-2',
      title: 'GAS LocalPredicted GameplayTag vs. Replicated bool bIsParryingLegacyFlag',
      context:
        'Parry stance must trigger instantly on input, interact cleanly with stamina/cooldowns, and roll back if the server already staggered the player.',
      chosenApproach:
        'Use UGameplayAbility with LocalPredicted policy, FScopedPredictionWindow, and State.Combat.ParryActive tag.',
      rationale:
        'Leverages GAS prediction-key rollback and tag-gating infrastructure already used by Vanguard’s stagger and cooldown systems.',
      alternatives: [
        {
          name: 'Replicated UPROPERTY(Replicated) bool bIsParryingLegacyFlag',
          summary: 'Toggle a replicated boolean on the character and mirror it locally.',
          pros: ['Less GAS boilerplate'],
          cons: ['Manual rollback on stagger race', 'Easy to drift out of sync with cooldowns and animations'],
          rejectedBecause: 'Caused stuck-parry animations whenever stagger arrived during round-trip.',
        },
      ],
    },
  ],
  verification: {
    summary:
      'Verified via Unreal Automation test suite, Dedicated Server PIE duel stress tests at 120ms + 3% packet loss, lag-switch exploit tests at 450ms, and Unreal Insights CPU profiling.',
    environment: 'UE 5.5 · Dedicated Server PIE · NetEmulation Profiles',
    cases: [
      {
        id: 'ver-1',
        name: 'Automated Parry Rewind & Frontal Cone Unit Test',
        kind: 'automated',
        status: 'pass',
        commandOrSetup: 'UnrealEditor-Cmd Vanguard -ExecCmds="Automation RunTests Vanguard.Combat.ParryRewind"',
        result: '3/3 assertions passed (110ms frontal parry pass, 600ms lag-switch clamp rejected, rear-flank rejected).',
      },
      {
        id: 'ver-2',
        name: 'Adverse Network Emulation Duel (120ms ping, 3% packet loss)',
        kind: 'manual',
        status: 'pass',
        commandOrSetup: 'Net PktLag=120; Net PktLoss=3; 50 timed melee parries + 15 stagger interrupts',
        result: '49/50 valid frontal parries registered cleanly; 15/15 stagger rejections rolled back client tags with 0 stuck states.',
      },
      {
        id: 'ver-3',
        name: 'Lag-Switch & Rear-Flank Exploit Matrix (450ms ping)',
        kind: 'manual',
        status: 'pass',
        commandOrSetup: 'Net PktLag=450; delayed block after melee impact + 180-degree backstab check',
        result: '0 retroactive parries beyond 150ms clamp; 0 rear-flank parries accepted.',
      },
      {
        id: 'ver-4',
        name: 'Combat Hot-Path CPU & Allocation Profile (Unreal Insights)',
        kind: 'benchmark',
        status: 'pass',
        commandOrSetup: 'Unreal Insights CPU/Memory trace — 64-player melee stress test (1,000 parries/min)',
        result: '0 B heap allocations in ParryHistory; EvaluateLagCompensatedParry averaged 0.008 ms.',
      },
    ],
  },
  revisions: [
    {
      id: 'rev-1',
      roundLabel: 'Round 1 Baseline (Initial AI Draft)',
      createdAt: '2026-12-18T18:45:00Z',
      summary:
        'Migrated bIsParryingLegacyFlag to LocalPredicted UParryGameplayAbility with State.Combat.ParryActive tag and initial FParryHistoryRingBuffer.',
      resolvedQaIds: [],
      affectedConceptIds: ['concept-gas-prediction', 'concept-rewind-ringbuffer'],
      metrics: {
        filesChanged: 2,
        additions: 112,
        deletions: 1,
        totalQa: 3,
        openQa: 3,
        answeredQa: 0,
        highRiskOpen: 3,
        flaggedAssumptions: 2,
        unverifiedAssumptions: 1,
        verifiedAssumptions: 1,
        verificationPass: 1,
        verificationFail: 1,
        verificationPending: 2,
        recheckSteps: 0,
        recheckConcepts: 0,
        recheckAnchors: 0,
      },
      fileDeltas: [
        {
          filePath: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.h',
          status: 'modified',
          additions: 44,
          deletions: 0,
          note: 'Added FParryWindowSnapshot, FParryHistoryRingBuffer, and UParryRewindComponent',
        },
        {
          filePath: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.cpp',
          status: 'modified',
          additions: 68,
          deletions: 1,
          note: 'Implemented predicted tag activation, ring buffer push/lookup, and EndAbility tag cleanup',
        },
      ],
    },
    {
      id: 'rev-2',
      roundLabel: 'Round 2 (Post-Combat Netcode Review)',
      createdAt: '2026-12-18T19:16:00Z',
      summary:
        'Added FMath::Clamp(ClientPingSeconds, 0.f, MaxRewindSeconds) anti-cheat cap and 120-degree frontal cone DotProduct check in EvaluateLagCompensatedParry().',
      resolvedQaIds: ['qa-1'],
      affectedConceptIds: ['concept-rewind-ringbuffer'],
      metrics: {
        filesChanged: 2,
        additions: 117,
        deletions: 1,
        totalQa: 3,
        openQa: 2,
        answeredQa: 1,
        highRiskOpen: 2,
        flaggedAssumptions: 1,
        unverifiedAssumptions: 1,
        verifiedAssumptions: 2,
        verificationPass: 3,
        verificationFail: 0,
        verificationPending: 1,
        recheckSteps: 2,
        recheckConcepts: 1,
        recheckAnchors: 1,
      },
      fileDeltas: [
        {
          filePath: '//Vanguard/Main/Source/Vanguard/Combat/ParryGameplayAbility.cpp',
          status: 'modified',
          additions: 5,
          deletions: 0,
          note: 'Added 150ms latency clamp (L73) and frontal cone DotProduct guard (L78-79)',
        },
      ],
    },
    {
      id: 'rev-3',
      roundLabel: 'Round 3 (Pre-Submit Hardening)',
      createdAt: '2026-12-18T19:36:00Z',
      summary:
        'Added ParryRewindAutomationTest.cpp covering 110ms pass, 600ms lag-switch rejection, and rear-flank bypass; verified observer replication and Insights profile ahead of cancel-truncation fix.',
      resolvedQaIds: ['qa-2'],
      affectedConceptIds: ['concept-gas-prediction'],
      metrics: {
        filesChanged: 3,
        additions: TOTAL_ADDITIONS,
        deletions: TOTAL_DELETIONS,
        totalQa: 3,
        openQa: 1,
        answeredQa: 2,
        highRiskOpen: 1,
        flaggedAssumptions: 1,
        unverifiedAssumptions: 0,
        verifiedAssumptions: 3,
        verificationPass: 4,
        verificationFail: 0,
        verificationPending: 0,
        recheckSteps: 0,
        recheckConcepts: 0,
        recheckAnchors: 0,
      },
      fileDeltas: [
        {
          filePath: '//Vanguard/Main/Source/Vanguard/Tests/ParryRewindAutomationTest.cpp',
          status: 'added',
          additions: testLines.length,
          deletions: 0,
          note: 'Added automated tests for 110ms parry, 600ms clamp, and rear-flank bypass',
        },
      ],
    },
  ],
  presentation: [
    {
      id: 'slide-1',
      kind: 'overview',
      title: 'CL #63104: Fixing Missed High-Latency Parries',
      subtitle: 'Executive pitch & diff stats',
      presenterNotes:
        'Start with player feel: at 120ms ping, checking parry state on server arrival cut a 220ms parry window down to 100ms.',
      enabled: true,
    },
    {
      id: 'slide-2',
      kind: 'change-map',
      title: 'Blast Radius & Subsystem Boundaries',
      subtitle: '3 files touched · GAS → Ring Buffer → Hit Resolver',
      presenterNotes:
        'Highlight the clean 3-layer separation: header wiring, core GAS/rewind logic, and dedicated automation tests.',
      enabled: true,
    },
    {
      id: 'slide-3',
      kind: 'concept',
      title: 'Core Concept: GAS Prediction Keys & Tag Gates',
      subtitle: 'Claim-ticket mental model & rollback sequence',
      refId: 'concept-gas-prediction',
      presenterNotes:
        'Walk through the 4 interactive stages so non-GAS reviewers see how FScopedPredictionWindow guarantees clean stagger rollback.',
      enabled: true,
    },
    {
      id: 'slide-4',
      kind: 'concept',
      title: 'Bounded Server Rewind & Anti-Cheat Clamping',
      subtitle: 'Restoring 220ms fairness while capping lag switches at 150ms',
      refId: 'concept-rewind-ringbuffer',
      presenterNotes:
        'Point at the bar chart: 120ms players get their full 220ms window back, while 400ms lag-switch attempts hit the 150ms wall.',
      enabled: true,
    },
    {
      id: 'slide-flow-graph',
      kind: 'flow-graph',
      title: 'Execution Flow & Branch Map',
      subtitle: 'Compare the Happy-Path Parry against Stagger Interrupt & Rollback',
      traceId: 'trace-happy-path',
      presenterNotes:
        'Orient reviewers on the full Client Predict → Server Rewind lane and the What-If fork into Stagger Rollback before stepping into lines.',
      enabled: true,
    },
    {
      id: 'slide-5',
      kind: 'trace-step',
      title: 'Live Trace: Zero-Alloc Ring Buffer Snapshot',
      subtitle: 'Happy Path · Step 4',
      traceId: 'trace-happy-path',
      refId: 'step-hp-4',
      presenterNotes: 'Spotlight TStaticArray<FParryWindowSnapshot, 16> — zero heap allocs even in 64-player melee fights.',
      enabled: true,
    },
    {
      id: 'slide-6',
      kind: 'trace-step',
      title: 'Live Trace: Clamped Rewind & Frontal Cone Check',
      subtitle: 'Happy Path · Step 7',
      traceId: 'trace-happy-path',
      refId: 'step-hp-7',
      presenterNotes: 'Highlight line 73 FMath::Clamp — addresses Alex’s lag-switch security question.',
      enabled: true,
    },
    {
      id: 'slide-7',
      kind: 'trace-step',
      title: 'Edge Case: Stagger Interrupt & Stale EndTime Catch',
      subtitle: 'Cancel & Race Audit · Step 3',
      traceId: 'trace-correction-replay',
      refId: 'step-err-3',
      presenterNotes: 'Call out Jordan’s open catch: EndAbility() needs to truncate ServerEndTime when bWasCancelled is true.',
      enabled: true,
    },
    {
      id: 'slide-8',
      kind: 'decisions',
      title: 'Design Tradeoffs & Alternatives Considered',
      subtitle: 'Why Bounded Server Rewind beat Arrival-Time & Client-Authoritative RPCs',
      presenterNotes: 'Pre-empt competitive integrity and architecture questions before opening the floor.',
      enabled: true,
    },
    {
      id: 'slide-9',
      kind: 'verification',
      title: 'Verification Proof & Benchmarks',
      subtitle: 'Automation suite, 120ms NetEmulation duels, lag-switch matrix & Insights',
      presenterNotes: 'Highlight 0 B allocations, 0.008ms lookup, and 0 retroactive parries at 450ms lag.',
      enabled: true,
    },
    {
      id: 'slide-10',
      kind: 'qa',
      title: 'Open Reviewer Questions & Live Q&A',
      subtitle: 'Address open threads and capture live review feedback',
      presenterNotes:
        'Flag the 1 remaining item (truncate ServerEndTime on bWasCancelled) we will patch before submit, then press Q for live questions.',
      enabled: true,
    },
  ],
};
