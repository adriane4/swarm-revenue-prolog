:- module(breakout_evolution, [
    detect_zero_lead_panic/3,
    mutate_breakout_strategy/3,
    promote_alpha_channel/2
]).

% Triggers Zero-Lead Panic Breakout Mode when:
%   - 2 or more consecutive radar scans return 0 hot leads, OR
%   - 15+ minutes pass with 0 live customer chats.
detect_zero_lead_panic(ConsecutiveZeroScans, MinutesSinceLiveChat, panic(active, Reason)) :-
    ConsecutiveZeroScans >= 2,
    !,
    format(atom(Reason), "zero_hot_leads_x~d", [ConsecutiveZeroScans]).
detect_zero_lead_panic(_ConsecutiveZeroScans, MinutesSinceLiveChat, panic(active, Reason)) :-
    MinutesSinceLiveChat >= 15,
    !,
    format(atom(Reason), "idle_live_chat_~dm", [MinutesSinceLiveChat]).
detect_zero_lead_panic(_ConsecutiveZeroScans, _MinutesSinceLiveChat, panic(standby, healthy)).

% Escalates keywords, widens channels, and proposes 2 trending mini-tools (EN/RW/FR).
mutate_breakout_strategy(panic(active, Reason), CurrentKeywords, strategy(Reason, MutatedKeywords, NewMiniTools, TargetLangs)) :-
    !,
    append(CurrentKeywords, [
        "urgent help",
        "broken deploy",
        "500 error",
        "production crash",
        "fix fast",
        "cv review urgent",
        "seo drop"
    ], RawKw),
    sort(RawKw, MutatedKeywords),
    NewMiniTools = [
        tool(instant_error_triage, "Instant Error & Stacktrace Triage", code_debug, 1.99),
        tool(cv_ats_booster, "60-Second CV & ATS Score Booster", cv_optimization, 1.49)
    ],
    TargetLangs = [en, rw, fr].
mutate_breakout_strategy(panic(standby, _), CurrentKeywords, strategy(none, CurrentKeywords, [], [en, rw, fr])).

% Selects highest-converting channel from list of channel(Name, Score).
promote_alpha_channel([First|Rest], BestChannel) :-
    pick_best(Rest, First, channel(BestChannel, _)).
promote_alpha_channel([], github_issues).

pick_best([], Best, Best).
pick_best([channel(Name, Score)|Rest], channel(_, BestScore), Winner) :-
    Score > BestScore,
    !,
    pick_best(Rest, channel(Name, Score), Winner).
pick_best([_|Rest], Best, Winner) :-
    pick_best(Rest, Best, Winner).
