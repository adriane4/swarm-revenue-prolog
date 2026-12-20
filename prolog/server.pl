:- module(swarm_server, [start_server/1, main/0]).

:- use_module(library(http/thread_httpd)).
:- use_module(library(http/http_dispatch)).
:- use_module(library(http/http_json)).
:- use_module(library(http/http_parameters)).
:- use_module(agent_engine).
:- use_module(human_reply).
:- use_module(payment_ledger).
:- use_module(telemetry_admin).

% HTTP route bindings
:- http_handler(root(health), handle_health, []).
:- http_handler(root(ping), handle_ping, []).
:- http_handler(root('api/telemetry'), handle_telemetry, []).
:- http_handler(root('api/bootstrap'), handle_bootstrap, [methods([post])]).
:- http_handler(root('api/bind'), handle_bind, [methods([post])]).
:- http_handler(root('api/analyze'), handle_analyze, [methods([post])]).
:- http_handler(root('api/reply'), handle_reply, [methods([post])]).
:- http_handler(root('api/payment/verify'), handle_payment_verify, [methods([post])]).
:- http_handler(root('api/learn'), handle_learn, [methods([post])]).
:- http_handler(root('api/invent'), handle_invent, [methods([post])]).
:- http_handler(root('api/kill-switch'), handle_kill_switch, [methods([post])]).

handle_health(_Request) :-
    telemetry_admin:swarm_summary(Summary),
    reply_json_dict(_{status: ok, engine: 'swi-prolog', summary: Summary}).

handle_ping(_Request) :-
    get_time(Now),
    reply_json_dict(_{pong: true, timestamp: Now}).

handle_telemetry(_Request) :-
    telemetry_admin:swarm_summary(Summary),
    agent_engine:active_agent_snapshot(Agents),
    agent_engine:micro_offer_snapshot(Offers),
    agent_engine:learned_pattern_snapshot(Patterns),
    agent_engine:strategy_weight_snapshot(Weights),
    payment_ledger:ledger_snapshot(Ledger),
    reply_json_dict(_{
        summary: Summary,
        agents: Agents,
        offers: Offers,
        patterns: Patterns,
        strategy_weights: Weights,
        ledger: Ledger
    }).

handle_bootstrap(_Request) :-
    agent_engine:bootstrap_day1_swarm(Result),
    reply_json_dict(Result).

handle_bind(Request) :-
    http_read_json_dict(Request, Body),
    CustomerId = Body.get(customer_id, 'cust_anon'),
    LeadText = Body.get(lead_text, 'Need urgent help today'),
    Lang = Body.get(language, auto),
    agent_engine:bind_lead(CustomerId, LeadText, Lang, Result),
    reply_json_dict(Result).

handle_analyze(Request) :-
    http_read_json_dict(Request, Body),
    LeadText = Body.get(lead_text, ''),
    Lang = Body.get(language, auto),
    agent_engine:deep_analyze_lead(LeadText, Lang, Analysis, OfferId),
    reply_json_dict(_{analysis: Analysis, recommended_offer_id: OfferId}).

handle_reply(Request) :-
    http_read_json_dict(Request, Body),
    Msg = Body.get(message, ''),
    Lang = Body.get(language, auto),
    Price = Body.get(price_rwf, 300),
    Preview = Body.get(preview, 'Step 1 checklist ready'),
    human_reply:sniper_reply(Msg, Lang, Price, Preview, Response),
    reply_json_dict(Response).

handle_payment_verify(Request) :-
    http_read_json_dict(Request, Body),
    AgentId = Body.get(agent_id, 1),
    Channel = Body.get(channel, mtn_momo),
    TxRef = Body.get(tx_reference, ''),
    Amount = Body.get(amount_rwf, 300),
    payment_ledger:verify_agent_ledger_amount(AgentId, Channel, TxRef, Amount, Result),
    reply_json_dict(Result).

handle_learn(Request) :-
    http_read_json_dict(Request, Body),
    PatId = Body.get(pattern_id, pat_custom),
    Tag = Body.get(pain_tag, conversion),
    Hook = Body.get(winning_hook, ''),
    agent_engine:swarm_learn(PatId, Tag, Hook),
    reply_json_dict(_{asserted: true, pattern_id: PatId, pain_tag: Tag}).

handle_invent(Request) :-
    http_read_json_dict(Request, Body),
    Topic = Body.get(pain_topic, 'Quick task automation'),
    Lang = Body.get(language, en),
    agent_engine:invent_micro_offer(Topic, Lang, Offer),
    reply_json_dict(Offer).

handle_kill_switch(Request) :-
    http_read_json_dict(Request, Body),
    Active = Body.get(active, false),
    telemetry_admin:set_kill_switch(Active),
    reply_json_dict(_{kill_switch_active: Active}).

start_server(Port) :-
    agent_engine:bootstrap_day1_swarm(_),
    http_server(http_dispatch, [port(Port)]),
    format('SWI-Prolog Swarm Server listening on port ~w~n', [Port]).

main :-
    (   getenv('PROLOG_PORT', PortAtom),
        atom_number(PortAtom, Port)
    ->  true
    ;   Port = 8081
    ),
    start_server(Port),
    thread_get_message(_).

:- initialization(main, main).
