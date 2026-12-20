:- module(agent_engine, [
    total_agents/1,
    shard_count/1,
    agent_shard/2,
    bootstrap_day1_swarm/1,
    bind_lead/4,
    deep_analyze_lead/4,
    adapt_strategy/4,
    fast_learn_cycle/2,
    invent_micro_offer/3,
    swarm_learn/3,
    nudge_due/2,
    recycle_lead/2,
    cancel_unpaid_invoice/2,
    run_until_swarm_complete/1,
    ensure_shard_dir/0,
    save_shard/1,
    load_shard/1,
    active_agent_snapshot/1,
    micro_offer_snapshot/1,
    learned_pattern_snapshot/1,
    strategy_weight_snapshot/1,
    interaction_count/1,
    increment_interaction/0
]).

:- use_module(library(lists)).
:- use_module(library(apply)).
:- use_module(library(filesex)).
:- use_module(library(time)).
:- use_module(payment_ledger).
:- use_module(telemetry_admin).

% Logical swarm scale: 1,000,000 1:1 agents sharded across 1,000 lazy disk shards.
total_agents(1000000).
shard_count(1000).

:- dynamic agent/4.             % agent(Id, CustomerId, State, ShardId)
:- dynamic agent_meta/6.        % agent_meta(Id, Language, OfferId, LastTs, Nudged, PainScore)
:- dynamic micro_offer/5.       % micro_offer(OfferId, Title, HookTemplate, PriceRwf, LangTag)
:- dynamic strategy_weight/3.   % strategy_weight(StrategyId, Weight, Wins)
:- dynamic learned_pattern/4.   % learned_pattern(PatternId, PainTag, WinningHook, Confidence)
:- dynamic interaction_counter/1.
:- dynamic initialized/0.

agent_shard(AgentId, ShardId) :-
    shard_count(Count),
    ShardId is (AgentId mod Count).

ensure_shard_dir :-
    (   exists_directory('shards')
    ->  true
    ;   make_directory('shards')
    ).

interaction_count(Count) :-
    (   interaction_counter(C)
    ->  Count = C
    ;   Count = 0
    ).

increment_interaction :-
    (   retract(interaction_counter(Old))
    ->  New is Old + 1
    ;   New = 1
    ),
    assertz(interaction_counter(New)),
    (   0 =:= (New mod 10)
    ->  fast_learn_cycle(New, _)
    ;   true
    ).

% Day-1 rapid bootstrap: pre-load high-converting seed micro-offers (100-500 RWF)
bootstrap_day1_swarm(Summary) :-
    ensure_shard_dir,
    (   initialized
    ->  true
    ;   assertz(initialized)
    ),
    retractall(micro_offer(_, _, _, _, _)),
    retractall(strategy_weight(_, _, _)),
    assertz(micro_offer(
        offer_cv_fix,
        '2-Min CV & Job Pitch Polish',
        'Saw you need faster interview replies. Want 2-line fix + preview for 300 RWF?',
        300,
        en
    )),
    assertz(micro_offer(
        offer_momo_tracker,
        'Instant Daily Cashflow Sheet',
        'Kubika neza amafaranga yawe buri munsi: urabona template ako kanya kuri 200 RWF.',
        200,
        rw
    )),
    assertz(micro_offer(
        offer_whatsapp_script,
        '3-Message Sales Closer Script',
        'Gagnez 2h par jour: 3 messages courts qui convertissent, apercu gratuit, 400 RWF.',
        400,
        fr
    )),
    assertz(micro_offer(
        offer_bug_triage,
        'Fast Error & Stacktrace Fix Card',
        'Fix that crash now before clients churn. Instant checklist + root cause: 500 RWF.',
        500,
        en
    )),
    assertz(micro_offer(
        offer_caption_pack,
        'Local Market Promo Hook Pack',
        'Abakiriya bareba ntibagure? Fata imigambo 10 ikurura abaguzi kuri 100 RWF gusa.',
        100,
        rw
    )),
    assertz(strategy_weight(pain_cost_anchor, 1.35, 18)),
    assertz(strategy_weight(free_preview_hook, 1.50, 24)),
    assertz(strategy_weight(urgency_timer_nudge, 1.15, 11)),
    assertz(strategy_weight(linguistic_mirror, 1.40, 21)),
    (   learned_pattern(_, _, _, _)
    ->  true
    ;   assertz(learned_pattern(
            pat_seed_01,
            urgency_loss,
            'Show 15% free preview first, anchor cost of inaction vs 200-500 RWF.',
            0.84
        )),
        assertz(learned_pattern(
            pat_seed_02,
            time_waste,
            'Mirror customer slang in under 20 words and ask one yes/no trigger.',
            0.79
        ))
    ),
    (   agent(1, _, _, _)
    ->  true
    ;   seed_demo_agents
    ),
    Summary = _{
        bootstrapped: true,
        offers_loaded: 5,
        strategies_loaded: 4,
        total_logical_agents: 1000000,
        shard_count: 1000
    }.

seed_demo_agents :-
    get_time(Now),
    bind_lead_internal(1, 'cust_kgl_101', 'en', offer_cv_fix, 300, Now),
    bind_lead_internal(2, 'cust_kgl_102', 'rw', offer_momo_tracker, 200, Now),
    bind_lead_internal(3, 'cust_kgl_103', 'fr', offer_whatsapp_script, 400, Now).

bind_lead_internal(AgentId, CustomerId, Lang, OfferId, QuotaRwf, Now) :-
    agent_shard(AgentId, ShardId),
    retractall(agent(AgentId, _, _, _)),
    retractall(agent_meta(AgentId, _, _, _, _, _)),
    assertz(agent(AgentId, CustomerId, awaiting_reply, ShardId)),
    assertz(agent_meta(AgentId, Lang, OfferId, Now, false, 72)),
    payment_ledger:init_agent_account(AgentId, CustomerId, QuotaRwf),
    save_shard(ShardId).

% Strict 1:1 lead binding
bind_lead(CustomerId, LeadText, PreferredLang, Result) :-
    deep_analyze_lead(LeadText, PreferredLang, Analysis, OfferId),
    next_available_agent_id(AgentId),
    agent_shard(AgentId, ShardId),
    micro_offer(OfferId, OfferTitle, _, PriceRwf, _),
    get_time(Now),
    atom_string(LangAtom, Analysis.language),
    retractall(agent(AgentId, _, _, _)),
    retractall(agent_meta(AgentId, _, _, _, _, _)),
    assertz(agent(AgentId, CustomerId, awaiting_reply, ShardId)),
    assertz(agent_meta(AgentId, LangAtom, OfferId, Now, false, Analysis.composite_score)),
    payment_ledger:init_agent_account(AgentId, CustomerId, PriceRwf),
    save_shard(ShardId),
    increment_interaction,
    Result = _{
        agent_id: AgentId,
        customer_id: CustomerId,
        shard_id: ShardId,
        state: awaiting_reply,
        offer_id: OfferId,
        offer_title: OfferTitle,
        target_quota_rwf: PriceRwf,
        remaining_rwf: PriceRwf,
        analysis: Analysis
    }.

next_available_agent_id(AgentId) :-
    total_agents(Max),
    findall(Id, agent(Id, _, _, _), Existing),
    (   Existing == []
    ->  AgentId = 1
    ;   max_list(Existing, MaxUsed),
        Candidate is MaxUsed + 1,
        (   Candidate =< Max
        ->  AgentId = Candidate
        ;   reclaim_recycled_agent(AgentId)
        )
    ).

reclaim_recycled_agent(AgentId) :-
    agent(AgentId, _, recycled, _), !.
reclaim_recycled_agent(AgentId) :-
    agent(AgentId, _, unpaid_timeout, _), !.

% 5-layer deep psychological pain & enjoyment scoring
deep_analyze_lead(LeadText, PreferredLang, Analysis, RecommendedOfferId) :-
    string_lower(LeadText, Lower),
    resolve_language(Lower, PreferredLang, Lang),
    score_surface_pain(Lower, SurfacePain),
    score_emotional_financial(Lower, EmotionalPain),
    score_inaction_cost(Lower, InactionCostRwf),
    score_immediate_relief(Lower, ReliefGain),
    score_urgency(Lower, Urgency),
    pick_offer_for_pain(Lower, Lang, RecommendedOfferId, PriceRwf),
    Ratio is round(InactionCostRwf / max(1, PriceRwf)),
    Composite is min(100, round(0.24 * SurfacePain + 0.26 * EmotionalPain + 0.22 * ReliefGain + 0.28 * Urgency)),
    Analysis = _{
        language: Lang,
        layer_1_surface_pain: SurfacePain,
        layer_2_emotional_financial_pain: EmotionalPain,
        layer_3_inaction_cost_rwf: InactionCostRwf,
        layer_3_offer_price_rwf: PriceRwf,
        layer_3_value_multiplier: Ratio,
        layer_4_immediate_relief_dopamine: ReliefGain,
        layer_5_urgency_signal: Urgency,
        composite_score: Composite
    }.

resolve_language(_, Preferred, Lang) :-
    Preferred \== '',
    Preferred \== auto,
    Preferred \== "auto",
    !,
    atom_string(Lang, Preferred).
resolve_language(Lower, _, rw) :-
    ( sub_string(Lower, _, _, _, "amafaranga")
    ; sub_string(Lower, _, _, _, "ndabona")
    ; sub_string(Lower, _, _, _, "murakoze")
    ; sub_string(Lower, _, _, _, "ndashaka")
    ; sub_string(Lower, _, _, _, "abakiriya")
    ), !.
resolve_language(Lower, _, fr) :-
    ( sub_string(Lower, _, _, _, "besoin")
    ; sub_string(Lower, _, _, _, "argent")
    ; sub_string(Lower, _, _, _, "urgent")
    ; sub_string(Lower, _, _, _, "clients")
    ; sub_string(Lower, _, _, _, "temps")
    ), !.
resolve_language(_, _, en).

score_surface_pain(Lower, Score) :-
    count_hits(Lower, ["stuck", "broken", "error", "slow", "no sales", "need", "help", "bura", "besoin", "probl"], Hits),
    Score is min(98, 48 + Hits * 14).

score_emotional_financial(Lower, Score) :-
    count_hits(Lower, ["losing", "loss", "late", "deadline", "rent", "debt", "stress", "clients", "churn", "peur", "amafaranga"], Hits),
    Score is min(99, 44 + Hits * 16).

score_inaction_cost(Lower, CostRwf) :-
    count_hits(Lower, ["client", "contract", "job", "interview", "launch", "daily", "business", "revenue"], Hits),
    CostRwf is 2500 + Hits * 3500.

score_immediate_relief(Lower, Score) :-
    count_hits(Lower, ["fast", "today", "now", "instant", "quick", "ako kanya", "vite", "maintenant", "fix", "template"], Hits),
    Score is min(98, 52 + Hits * 13).

score_urgency(Lower, Score) :-
    count_hits(Lower, ["urgent", "today", "tonight", "asap", "now", "deadline", "nonaha", "immediate", "vite"], Hits),
    Score is min(100, 40 + Hits * 18).

count_hits(_, [], 0).
count_hits(Text, [Term|Rest], Total) :-
    count_hits(Text, Rest, Sub),
    (   sub_string(Text, _, _, _, Term)
    ->  Total is Sub + 1
    ;   Total = Sub
    ).

pick_offer_for_pain(Lower, _, offer_bug_triage, 500) :-
    ( sub_string(Lower, _, _, _, "error")
    ; sub_string(Lower, _, _, _, "bug")
    ; sub_string(Lower, _, _, _, "crash")
    ), !.
pick_offer_for_pain(Lower, _, offer_cv_fix, 300) :-
    ( sub_string(Lower, _, _, _, "cv")
    ; sub_string(Lower, _, _, _, "job")
    ; sub_string(Lower, _, _, _, "interview")
    ), !.
pick_offer_for_pain(Lower, _, offer_momo_tracker, 200) :-
    ( sub_string(Lower, _, _, _, "amafaranga")
    ; sub_string(Lower, _, _, _, "money")
    ; sub_string(Lower, _, _, _, "cash")
    ; sub_string(Lower, _, _, _, "budget")
    ), !.
pick_offer_for_pain(_, fr, offer_whatsapp_script, 400) :- !.
pick_offer_for_pain(_, rw, offer_caption_pack, 100) :- !.
pick_offer_for_pain(_, _, offer_cv_fix, 300).

% Mutate strategy weights based on outcome
adapt_strategy(StrategyId, Outcome, Delta, NewWeight) :-
    atom_string(StratAtom, StrategyId),
    (   retract(strategy_weight(StratAtom, OldW, Wins))
    ->  true
    ;   OldW = 1.0, Wins = 0
    ),
    (   Outcome == win
    ->  Adj is abs(Delta), NewWins is Wins + 1
    ;   Adj is -abs(Delta) * 0.5, NewWins = Wins
    ),
    Raw is OldW + Adj,
    NewWeight is max(0.25, min(3.0, Raw)),
    assertz(strategy_weight(StratAtom, NewWeight, NewWins)),
    increment_interaction.

% Fast learning cycle executed every 10 interactions
fast_learn_cycle(CycleCount, Result) :-
    findall(W-S, strategy_weight(S, W, _), Pairs),
    keysort(Pairs, Sorted),
    reverse(Sorted, Top),
    (   Top = [BestW-BestStrat | _]
    ->  format(atom(PatId), 'pat_cycle_~w', [CycleCount]),
        format(atom(HookNote), 'Auto-promoted ~w (weight ~2f) at interaction ~w.', [BestStrat, BestW, CycleCount]),
        swarm_learn(PatId, fast_cycle, HookNote),
        Result = _{cycle: CycleCount, promoted_strategy: BestStrat, weight: BestW}
    ;   Result = _{cycle: CycleCount, promoted_strategy: none, weight: 0.0}
    ).

% Synthesize zero-cost micro-offer for unmet internet pain
invent_micro_offer(PainTopic, LangInput, NewOffer) :-
    atom_string(Lang, LangInput),
    get_time(Now),
    Stamp is round(Now),
    format(atom(OfferId), 'offer_inv_~w', [Stamp]),
    format(string(Title), 'Quick Solve: ~w', [PainTopic]),
    (   Lang == rw
    ->  format(string(Hook), 'Ikibazo cya ~w? Reba 15% y\'igisubizo ako kanya, byose kuri 250 RWF.', [PainTopic]),
        Price = 250
    ;   Lang == fr
    ->  format(string(Hook), 'Blocage sur ~w ? Apercu instantane gratuit, solution complete a 300 RWF.', [PainTopic]),
        Price = 300
    ;   format(string(Hook), 'Stuck on ~w? Grab the 15% instant preview, full kit 300 RWF.', [PainTopic]),
        Price = 300
    ),
    assertz(micro_offer(OfferId, Title, Hook, Price, Lang)),
    format(atom(PatId), 'pat_inv_~w', [Stamp]),
    swarm_learn(PatId, micro_invention, Hook),
    NewOffer = _{
        offer_id: OfferId,
        title: Title,
        hook_template: Hook,
        price_rwf: Price,
        language: Lang
    }.

% Share learned pattern across all 1,000,000 logical agents
swarm_learn(PatternId, PainTag, WinningHook) :-
    atom_string(PatAtom, PatternId),
    atom_string(TagAtom, PainTag),
    retractall(learned_pattern(PatAtom, _, _, _)),
    assertz(learned_pattern(PatAtom, TagAtom, WinningHook, 0.88)).

% Zero-idle-waste timer rules
nudge_due(AgentId, Status) :-
    agent(AgentId, _, awaiting_reply, ShardId),
    retract(agent_meta(AgentId, Lang, OfferId, LastTs, false, Score)),
    get_time(Now),
    Elapsed is Now - LastTs,
    (   Elapsed >= 600
    ->  assertz(agent_meta(AgentId, Lang, OfferId, Now, true, Score)),
        save_shard(ShardId),
        Status = nudge_sent
    ;   assertz(agent_meta(AgentId, Lang, OfferId, LastTs, false, Score)),
        Status = not_due
    ).

recycle_lead(AgentId, Status) :-
    agent(AgentId, CustomerId, awaiting_reply, ShardId),
    agent_meta(AgentId, _, _, LastTs, _, _),
    get_time(Now),
    Elapsed is Now - LastTs,
    (   Elapsed >= 1800
    ->  retract(agent(AgentId, CustomerId, awaiting_reply, ShardId)),
        assertz(agent(AgentId, unbound, recycled, ShardId)),
        save_shard(ShardId),
        Status = recycled
    ;   Status = active
    ).

cancel_unpaid_invoice(AgentId, Status) :-
    agent(AgentId, CustomerId, awaiting_payment, ShardId),
    payment_ledger:remaining_for_agent(AgentId, Rem),
    Rem > 0,
    retract(agent(AgentId, CustomerId, awaiting_payment, ShardId)),
    assertz(agent(AgentId, unbound, unpaid_timeout, ShardId)),
    save_shard(ShardId),
    Status = unpaid_timeout.

% Check completion condition for the 1,000,000-agent swarm
run_until_swarm_complete(Status) :-
    (   telemetry_admin:kill_switch_active
    ->  Status = halted_by_kill_switch
    ;   total_agents(Target),
        findall(Id, (
            agent(Id, _, paid_complete, _),
            payment_ledger:remaining_for_agent(Id, 0)
        ), DoneList),
        length(DoneList, Done),
        (   Done >= Target
        ->  Status = swarm_complete
        ;   Remaining is Target - Done,
            Status = running(Remaining)
        )
    ).

% Atomic shard persistence to disk
save_shard(ShardId) :-
    ensure_shard_dir,
    format(atom(Path), 'shards/shard_~w.pl', [ShardId]),
    format(atom(Tmp), 'shards/shard_~w.tmp', [ShardId]),
    setup_call_cleanup(
        open(Tmp, write, Stream),
        (
            forall(
                agent(Id, Cust, State, ShardId),
                format(Stream, '~q.~n', [agent(Id, Cust, State, ShardId)])
            )
        ),
        close(Stream)
    ),
    rename_file(Tmp, Path).

load_shard(ShardId) :-
    format(atom(Path), 'shards/shard_~w.pl', [ShardId]),
    (   exists_file(Path)
    ->  retractall(agent(_, _, _, ShardId)),
        setup_call_cleanup(
            open(Path, read, Stream),
            read_terms(Stream),
            close(Stream)
        )
    ;   true
    ).

read_terms(Stream) :-
    read(Stream, Term),
    (   Term == end_of_file
    ->  true
    ;   assertz(Term),
        read_terms(Stream)
    ).

active_agent_snapshot(List) :-
    findall(_{
        agent_id: Id,
        customer_id: Cust,
        state: State,
        shard_id: ShardId
    }, agent(Id, Cust, State, ShardId), List).

micro_offer_snapshot(List) :-
    findall(_{
        offer_id: Id,
        title: Title,
        hook_template: Hook,
        price_rwf: Price,
        language: Lang
    }, micro_offer(Id, Title, Hook, Price, Lang), List).

learned_pattern_snapshot(List) :-
    findall(_{
        pattern_id: Id,
        pain_tag: Tag,
        winning_hook: Hook,
        confidence: Conf
    }, learned_pattern(Id, Tag, Hook, Conf), List).

strategy_weight_snapshot(List) :-
    findall(_{
        strategy_id: Id,
        weight: W,
        wins: Wins
    }, strategy_weight(Id, W, Wins), List).
