:- module(self_coder_rules, [
    validate_skill_safety/2,
    rank_skill_roi/3
]).

% Static allowlist/denylist rules checked before any sandboxed JS skill runs in node:vm.
forbidden_token("eval(").
forbidden_token("Function(").
forbidden_token("child_process").
forbidden_token("require(").
forbidden_token("import ").
forbidden_token("process.").
forbidden_token("globalThis").
forbidden_token("fs.").
forbidden_token("http.").
forbidden_token("https.").
forbidden_token("net.").
forbidden_token("fetch(").
forbidden_token("XMLHttpRequest").
forbidden_token("__dirname").
forbidden_token("__filename").
forbidden_token("constructor.constructor").

validate_skill_safety(CodeString, rejected(Token)) :-
    forbidden_token(Token),
    sub_string(CodeString, _, _, _, Token),
    !.
validate_skill_safety(CodeString, rejected(empty_code)) :-
    string_length(CodeString, Len),
    Len < 10,
    !.
validate_skill_safety(_CodeString, approved(sandbox_safe)).

% Rank generated skills by ROI = (RevenueUsd * 100) + (Runs * 2) - (Failures * 25).
rank_skill_roi(RevenueUsd, Runs, Score) :-
    number(RevenueUsd),
    integer(Runs),
    Score is round((RevenueUsd * 100) + (Runs * 2)).
