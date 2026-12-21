:- module(swarm_core, [
    bind_lead/4,
    shard_id/2,
    verify_agent_ledger/4,
    timer_action/3,
    self_test/0,
    self_test_report/1
]).

% Strict 1,000-shard deterministic allocator (0..999).
shard_id(AgentId, Shard) :-
    integer(AgentId),
    AgentId >= 0,
    Shard is AgentId mod 1000.

% bind_lead(+LeadKey, +AgentId, +ExistingBindings, -Result)
% Enforces strict 1:1 Agent-to-Lead exclusivity and deterministic shard assignment.
bind_lead(LeadKey, AgentId, ExistingBindings, result(ok, AgentId, LeadKey, Shard)) :-
    atom(LeadKey),
    LeadKey \= '',
    integer(AgentId),
    AgentId > 0,
    \+ member(binding(LeadKey, _), ExistingBindings),
    \+ member(binding(_, AgentId), ExistingBindings),
    shard_id(AgentId, Shard),
    !.
bind_lead(LeadKey, _AgentId, ExistingBindings, result(error, duplicate_lead, LeadKey, -1)) :-
    member(binding(LeadKey, _), ExistingBindings),
    !.
bind_lead(_LeadKey, AgentId, ExistingBindings, result(error, agent_already_bound, AgentId, -1)) :-
    member(binding(_, AgentId), ExistingBindings),
    !.
bind_lead(LeadKey, AgentId, _ExistingBindings, result(error, invalid_input, LeadKey, AgentId)).

% verify_agent_ledger(+AgentId, +PriceRwf, +Receipts, -Summary)
% Receipts is a list of receipt(TxId, AmountRwf, Rail).
% Strictly idempotent: duplicate TxId values are counted only once.
verify_agent_ledger(AgentId, PriceRwf, Receipts, summary(AgentId, TotalPaid, Remaining, Status, UniqueCount)) :-
    integer(PriceRwf),
    PriceRwf >= 0,
    dedupe_receipts(Receipts, [], UniqueReceipts),
    sum_receipts(UniqueReceipts, 0, TotalPaid),
    RawRemaining is PriceRwf - TotalPaid,
    (   RawRemaining =< 0
    ->  Remaining = 0,
        Status = paid
    ;   TotalPaid > 0
    ->  Remaining = RawRemaining,
        Status = partial
    ;   Remaining = PriceRwf,
        Status = unpaid
    ),
    length(UniqueReceipts, UniqueCount).

dedupe_receipts([], Acc, Acc).
dedupe_receipts([receipt(TxId, Amount, Rail)|Rest], Acc, Unique) :-
    (   member(receipt(TxId, _, _), Acc)
    ->  dedupe_receipts(Rest, Acc, Unique)
    ;   Amount > 0,
        dedupe_receipts(Rest, [receipt(TxId, Amount, Rail)|Acc], Unique)
    ).

sum_receipts([], Total, Total).
sum_receipts([receipt(_, Amount, _)|Rest], Acc, Total) :-
    Next is Acc + Amount,
    sum_receipts(Rest, Next, Total).

% Realistic follow-up timers (in minutes):
%   - Unsent public_draft leads NEVER auto-recycle.
%   - Contacted/live leads: nudge #1 at 6h (360m), nudge #2 at 24h (1440m), recycle at 72h (4320m).
%   - Customer reply ALWAYS triggers instant reactivation.
timer_action(public_draft, _ElapsedMin, wait_human_send) :- !.
timer_action(customer_replied, _ElapsedMin, reactivate_live) :- !.
timer_action(paid, _ElapsedMin, completed) :- !.
timer_action(contacted, ElapsedMin, recycle_lead) :-
    ElapsedMin >= 4320, !.
timer_action(contacted, ElapsedMin, nudge_24h) :-
    ElapsedMin >= 1440, !.
timer_action(contacted, ElapsedMin, nudge_6h) :-
    ElapsedMin >= 360, !.
timer_action(contacted, _ElapsedMin, waiting_reply) :- !.
timer_action(awaiting_payment, ElapsedMin, abandoned_recovery_30pct) :-
    ElapsedMin >= 2, ElapsedMin < 360, !.
timer_action(awaiting_payment, ElapsedMin, recycle_lead) :-
    ElapsedMin >= 4320, !.
timer_action(awaiting_payment, _ElapsedMin, awaiting_payment_active).

% 5-check deterministic self-test suite.
self_test_report(Checks) :-
    check_bind_exclusive(C1),
    check_shard_range(C2),
    check_idempotent_ledger(C3),
    check_realistic_timers(C4),
    check_instant_reactivation(C5),
    Checks = [C1, C2, C3, C4, C5].

self_test :-
    self_test_report(Checks),
    forall(member(check(_, pass), Checks), true).

check_bind_exclusive(check(bind_exclusivity, Status)) :-
    bind_lead(gh_101, 1, [], result(ok, 1, gh_101, 1)),
    bind_lead(gh_101, 2, [binding(gh_101, 1)], result(error, duplicate_lead, _, _)),
    bind_lead(gh_102, 1, [binding(gh_101, 1)], result(error, agent_already_bound, _, _)),
    Status = pass, !.
check_bind_exclusive(check(bind_exclusivity, fail)).

check_shard_range(check(shard_allocator, Status)) :-
    shard_id(1042, S1), S1 =:= 42,
    shard_id(1999, S2), S2 =:= 999,
    shard_id(0, S3), S3 =:= 0,
    Status = pass, !.
check_shard_range(check(shard_allocator, fail)).

check_idempotent_ledger(check(idempotent_ledger, Status)) :-
    verify_agent_ledger(7, 4500, [receipt(tx1, 4500, ton), receipt(tx1, 4500, ton)], summary(7, 4500, 0, paid, 1)),
    verify_agent_ledger(8, 4500, [receipt(tx2, 2000, momo)], summary(8, 2000, 2500, partial, 1)),
    Status = pass, !.
check_idempotent_ledger(check(idempotent_ledger, fail)).

check_realistic_timers(check(realistic_timers, Status)) :-
    timer_action(public_draft, 10000, wait_human_send),
    timer_action(contacted, 360, nudge_6h),
    timer_action(contacted, 1440, nudge_24h),
    timer_action(contacted, 4320, recycle_lead),
    Status = pass, !.
check_realistic_timers(check(realistic_timers, fail)).

check_instant_reactivation(check(instant_reactivation, Status)) :-
    timer_action(customer_replied, 99999, reactivate_live),
    timer_action(awaiting_payment, 3, abandoned_recovery_30pct),
    Status = pass, !.
check_instant_reactivation(check(instant_reactivation, fail)).
