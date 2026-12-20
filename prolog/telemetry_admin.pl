:- module(telemetry_admin, [
    swarm_summary/1,
    shard_health/2,
    set_kill_switch/1,
    kill_switch_active/0
]).

:- use_module(library(lists)).
:- use_module(payment_ledger).
:- use_module(human_reply).

:- dynamic kill_switch/1.

kill_switch_active :-
    kill_switch(true).

set_kill_switch(State) :-
    retractall(kill_switch(_)),
    (   State == true
    ->  assertz(kill_switch(true))
    ;   assertz(kill_switch(false))
    ).

swarm_summary(Summary) :-
    payment_ledger:total_remaining_rwf(RemainingRwf),
    payment_ledger:total_revenue_rwf(RevenueRwf),
    payment_ledger:credential_readiness(Readiness),
    human_reply:cache_stats(CacheStats),
    (   kill_switch_active -> Killed = true ; Killed = false ),
    Summary = _{
        target_agents: 1000000,
        shards_configured: 1000,
        total_remaining_rwf: RemainingRwf,
        total_revenue_rwf: RevenueRwf,
        compute_cost_usd: 0.0,
        kill_switch_active: Killed,
        payment: Readiness,
        cache: CacheStats
    }.

shard_health(ShardId, Health) :-
    (   ShardId >= 0, ShardId < 1000
    ->  format(atom(Path), 'shards/shard_~w.pl', [ShardId]),
        (   exists_file(Path) -> Persisted = true ; Persisted = false ),
        Health = _{shard_id: ShardId, status: healthy, persisted_on_disk: Persisted}
    ;   Health = _{shard_id: ShardId, status: out_of_range, persisted_on_disk: false}
    ).
