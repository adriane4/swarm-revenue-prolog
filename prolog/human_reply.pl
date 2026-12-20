:- module(human_reply, [
    sniper_reply/5,
    enforce_word_limit/3,
    detect_language/2,
    circuit_breaker_status/1,
    trip_circuit_breaker/1,
    reset_circuit_breaker/0,
    cache_stats/1
]).

:- use_module(library(lists)).
:- use_module(library(pcre)).

:- dynamic reply_cache/3.        % reply_cache(Key, Lang, Reply)
:- dynamic circuit_state/2.      % circuit_state(closed|open, Reason)
:- dynamic cache_hit_count/1.
:- dynamic llm_fallback_count/1.

init_reply_state :-
    ( circuit_state(_, _) -> true ; assertz(circuit_state(closed, nominal)) ),
    ( cache_hit_count(_) -> true ; assertz(cache_hit_count(0)) ),
    ( llm_fallback_count(_) -> true ; assertz(llm_fallback_count(0)) ).

% Main Sniper-Chat entry: guarantees <= 25 words, mirrors customer language, cache-first.
sniper_reply(CustomerMsg, LangHint, PriceRwf, PreviewHint, Response) :-
    init_reply_state,
    detect_language_with_hint(CustomerMsg, LangHint, Lang),
    normalize_space(string(NormMsg), CustomerMsg),
    string_lower(NormMsg, Key),
    (   reply_cache(Key, Lang, Cached)
    ->  bump_counter(cache_hit_count),
        Source = cache_zero_cost,
        RawText = Cached
    ;   template_reply(Lang, PriceRwf, PreviewHint, Template),
        Source = deterministic_rule_zero_cost,
        RawText = Template,
        assertz(reply_cache(Key, Lang, Template)),
        bump_counter(cache_hit_count)
    ),
    enforce_word_limit(RawText, 25, FinalReply),
    count_words(FinalReply, WordCount),
    circuit_breaker_status(Circuit),
    Response = _{
        reply: FinalReply,
        word_count: WordCount,
        within_limit: true,
        language: Lang,
        source: Source,
        circuit_breaker: Circuit,
        compute_cost_usd: 0.0
    }.

detect_language_with_hint(_, Hint, Lang) :-
    Hint \== "",
    Hint \== auto,
    Hint \== "auto",
    !,
    atom_string(Lang, Hint).
detect_language_with_hint(Msg, _, Lang) :-
    detect_language(Msg, Lang).

detect_language(Msg, rw) :-
    string_lower(Msg, L),
    ( sub_string(L, _, _, _, "amafaranga")
    ; sub_string(L, _, _, _, "ndashaka")
    ; sub_string(L, _, _, _, "murakoze")
    ; sub_string(L, _, _, _, "abakiriya")
    ; sub_string(L, _, _, _, "bite")
    ), !.
detect_language(Msg, fr) :-
    string_lower(Msg, L),
    ( sub_string(L, _, _, _, "besoin")
    ; sub_string(L, _, _, _, "bonjour")
    ; sub_string(L, _, _, _, "urgent")
    ; sub_string(L, _, _, _, "merci")
    ; sub_string(L, _, _, _, "temps")
    ), !.
detect_language(Msg, mixed) :-
    string_lower(Msg, L),
    ( sub_string(L, _, _, _, "momo")
    ; sub_string(L, _, _, _, "bro")
    ; sub_string(L, _, _, _, "plz")
    ),
    ( sub_string(L, _, _, _, "rwf")
    ; sub_string(L, _, _, _, "amafaranga")
    ; sub_string(L, _, _, _, "vite")
    ), !.
detect_language(_, en).

template_reply(rw, PriceRwf, Preview, Reply) :-
    format(string(Reply),
        'Byumvikanye! Dore 15%% y\'igisubizo: ~w. Ushaka byose uyu munsi? Ni ~w RWF gusa.',
        [Preview, PriceRwf]).
template_reply(fr, PriceRwf, Preview, Reply) :-
    format(string(Reply),
        'Compris. Apercu 15%% : ~w. Je debloque la suite pour ~w RWF ?',
        [Preview, PriceRwf]).
template_reply(mixed, PriceRwf, Preview, Reply) :-
    format(string(Reply),
        'Got you! 15%% preview: ~w. Unlock full fix kwa MoMo, ~w RWF gusa?',
        [Preview, PriceRwf]).
template_reply(_, PriceRwf, Preview, Reply) :-
    format(string(Reply),
        'Got it. Free 15%% preview: ~w. Want the full kit now for ~w RWF?',
        [Preview, PriceRwf]).

enforce_word_limit(Text, MaxWords, Clamped) :-
    split_string(Text, " \t\n\r", " \t\n\r", Words),
    take_first(MaxWords, Words, Limited),
    atomics_to_string(Limited, " ", Clamped).

take_first(0, _, []) :- !.
take_first(_, [], []) :- !.
take_first(N, [H|T], [H|R]) :-
    N > 0,
    N1 is N - 1,
    take_first(N1, T, R).

count_words(Text, Count) :-
    split_string(Text, " \t\n\r", " \t\n\r", Words),
    exclude(=(""), Words, Clean),
    length(Clean, Count).

circuit_breaker_status(_{state: State, reason: Reason}) :-
    init_reply_state,
    circuit_state(State, Reason).

trip_circuit_breaker(Reason) :-
    retractall(circuit_state(_, _)),
    assertz(circuit_state(open, Reason)).

reset_circuit_breaker :-
    retractall(circuit_state(_, _)),
    assertz(circuit_state(closed, nominal)).

bump_counter(PredName) :-
    Goal =.. [PredName, Old],
    (   retract(Goal)
    ->  New is Old + 1
    ;   New = 1
    ),
    NewGoal =.. [PredName, New],
    assertz(NewGoal).

cache_stats(_{cache_hits: Hits, llm_fallbacks: Fallbacks}) :-
    init_reply_state,
    cache_hit_count(Hits),
    llm_fallback_count(Fallbacks).
