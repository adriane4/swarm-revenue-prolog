:- module(psychology_closer, [
    detect_language/2,
    detect_objection/2,
    deep_analyze_lead/4,
    sniper_pitch/4
]).

% Detect customer language: rw (Kinyarwanda), fr (French), en (English), or mixed.
detect_language(TextLower, rw) :-
    (   sub_string(TextLower, _, _, _, "muraho")
    ;   sub_string(TextLower, _, _, _, "ndemeye")
    ;   sub_string(TextLower, _, _, _, "kwishyura")
    ;   sub_string(TextLower, _, _, _, "nshaka")
    ;   sub_string(TextLower, _, _, _, "ohereza")
    ;   sub_string(TextLower, _, _, _, "amafaranga")
    ;   sub_string(TextLower, _, _, _, "ikibazo")
    ;   sub_string(TextLower, _, _, _, "mfasha")
    ;   sub_string(TextLower, _, _, _, "yego")
    ;   sub_string(TextLower, _, _, _, "byiza")
    ;   sub_string(TextLower, _, _, _, "kora")
    ), !.
detect_language(TextLower, fr) :-
    (   sub_string(TextLower, _, _, _, "bonjour")
    ;   sub_string(TextLower, _, _, _, "merci")
    ;   sub_string(TextLower, _, _, _, "payer")
    ;   sub_string(TextLower, _, _, _, "combien")
    ;   sub_string(TextLower, _, _, _, "erreur")
    ;   sub_string(TextLower, _, _, _, "besoin")
    ;   sub_string(TextLower, _, _, _, "aide")
    ), !.
detect_language(_TextLower, en).

% Detect primary buyer objection or intent signal.
detect_objection(TextLower, price_objection) :-
    (   sub_string(TextLower, _, _, _, "expensive")
    ;   sub_string(TextLower, _, _, _, "too much")
    ;   sub_string(TextLower, _, _, _, "cheaper")
    ;   sub_string(TextLower, _, _, _, "discount")
    ;   sub_string(TextLower, _, _, _, "bihenze")
    ;   sub_string(TextLower, _, _, _, "cher")
    ), !.
detect_objection(TextLower, trust_objection) :-
    (   sub_string(TextLower, _, _, _, "scam")
    ;   sub_string(TextLower, _, _, _, "real")
    ;   sub_string(TextLower, _, _, _, "trust")
    ;   sub_string(TextLower, _, _, _, "proof")
    ;   sub_string(TextLower, _, _, _, "preview")
    ;   sub_string(TextLower, _, _, _, "wizeye")
    ;   sub_string(TextLower, _, _, _, "fiable")
    ), !.
detect_objection(TextLower, speed_objection) :-
    (   sub_string(TextLower, _, _, _, "how long")
    ;   sub_string(TextLower, _, _, _, "urgent")
    ;   sub_string(TextLower, _, _, _, "asap")
    ;   sub_string(TextLower, _, _, _, "now")
    ;   sub_string(TextLower, _, _, _, "vuba")
    ;   sub_string(TextLower, _, _, _, "rapide")
    ), !.
detect_objection(TextLower, payment_ready) :-
    (   sub_string(TextLower, _, _, _, "pay")
    ;   sub_string(TextLower, _, _, _, "wallet")
    ;   sub_string(TextLower, _, _, _, "address")
    ;   sub_string(TextLower, _, _, _, "ton")
    ;   sub_string(TextLower, _, _, _, "momo")
    ;   sub_string(TextLower, _, _, _, "kwishyura")
    ;   sub_string(TextLower, _, _, _, "ndemeye")
    ;   sub_string(TextLower, _, _, _, "ohereza")
    ), !.
detect_objection(_TextLower, technical_inquiry).

% deep_analyze_lead(+TextLower, +AgeMinutes, +Source, -Analysis)
deep_analyze_lead(TextLower, AgeMinutes, Source, analysis(Lang, Objection, UrgencyScore, Category, RecPriceUsd)) :-
    detect_language(TextLower, Lang),
    detect_objection(TextLower, Objection),
    urgency_score(TextLower, AgeMinutes, UrgencyScore),
    infer_category(TextLower, Category),
    recommend_price(Category, UrgencyScore, Source, RecPriceUsd).

urgency_score(TextLower, AgeMinutes, Score) :-
    (   AgeMinutes =< 10 -> Base = 92
    ;   AgeMinutes =< 60 -> Base = 78
    ;   AgeMinutes =< 360 -> Base = 60
    ;   Base = 40
    ),
    (   (   sub_string(TextLower, _, _, _, "urgent")
        ;   sub_string(TextLower, _, _, _, "crash")
        ;   sub_string(TextLower, _, _, _, "broken")
        ;   sub_string(TextLower, _, _, _, "error")
        ;   sub_string(TextLower, _, _, _, "500")
        ;   sub_string(TextLower, _, _, _, "deadline")
        )
    ->  Boost = 8
    ;   Boost = 0
    ),
    Raw is Base + Boost,
    Score is min(100, Raw).

infer_category(TextLower, code_debug) :-
    (   sub_string(TextLower, _, _, _, "bug")
    ;   sub_string(TextLower, _, _, _, "error")
    ;   sub_string(TextLower, _, _, _, "exception")
    ;   sub_string(TextLower, _, _, _, "traceback")
    ;   sub_string(TextLower, _, _, _, "typescript")
    ;   sub_string(TextLower, _, _, _, "deploy")
    ;   sub_string(TextLower, _, _, _, "docker")
    ), !.
infer_category(TextLower, cv_optimization) :-
    (   sub_string(TextLower, _, _, _, "cv")
    ;   sub_string(TextLower, _, _, _, "resume")
    ;   sub_string(TextLower, _, _, _, "job")
    ;   sub_string(TextLower, _, _, _, "interview")
    ), !.
infer_category(TextLower, landing_audit) :-
    (   sub_string(TextLower, _, _, _, "seo")
    ;   sub_string(TextLower, _, _, _, "landing")
    ;   sub_string(TextLower, _, _, _, "conversion")
    ;   sub_string(TextLower, _, _, _, "bounce")
    ), !.
infer_category(_TextLower, automation_blueprint).

recommend_price(code_debug, Urgency, _Source, 4.99) :- Urgency >= 85, !.
recommend_price(code_debug, _Urgency, _Source, 2.99) :- !.
recommend_price(cv_optimization, _Urgency, _Source, 2.49) :- !.
recommend_price(landing_audit, _Urgency, _Source, 3.49) :- !.
recommend_price(_Category, _Urgency, _Source, 1.99).

% <=25-word high-converting sniper pitch tailored by language and objection.
sniper_pitch(rw, Objection, PriceUsd, Pitch) :-
    objection_line_rw(Objection, Line),
    format(string(Pitch), "~w Igisubizo cy'umwimerere ni $~2f (rebaho mbere yo kwishyura).", [Line, PriceUsd]).
sniper_pitch(fr, Objection, PriceUsd, Pitch) :-
    objection_line_fr(Objection, Line),
    format(string(Pitch), "~w Solution rapide des $~2f avec apercu avant paiement.", [Line, PriceUsd]).
sniper_pitch(_En, Objection, PriceUsd, Pitch) :-
    objection_line_en(Objection, Line),
    format(string(Pitch), "~w Instant verified fix at $~2f — preview free before paying.", [Line, PriceUsd]).

objection_line_rw(price_objection, "Twagabanyije 30% nonaha.").
objection_line_rw(trust_objection, "Reba preview yawe mbere y'uko wishyura.").
objection_line_rw(speed_objection, "Turagikora ubu mu minota mike.").
objection_line_rw(payment_ready, "Adresse ya TON na MoMo birahari.").
objection_line_rw(_, "Nabonye ikibazo cyawe, mfite igisubizo.").

objection_line_fr(price_objection, "Remise immediate de 30% disponible.").
objection_line_fr(trust_objection, "Verifiez l'apercu gratuit avant paiement.").
objection_line_fr(speed_objection, "Diagnostic livre en quelques minutes.").
objection_line_fr(payment_ready, "Lien TON, Carte et Mobile Money prets.").
objection_line_fr(_, "J'ai analyse votre probleme exact.").

objection_line_en(price_objection, "30% fast-action discount unlocked now.").
objection_line_en(trust_objection, "Zero risk: inspect watermarked proof first.").
objection_line_en(speed_objection, "Root-cause patch ready in minutes.").
objection_line_en(payment_ready, "TON, Card, Stars & MoMo ready.").
objection_line_en(_, "Spotted your exact bottleneck.").
