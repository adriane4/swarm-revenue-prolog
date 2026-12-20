:- module(payment_ledger, [
    payment_mode/1,
    credential_readiness/1,
    init_agent_account/3,
    verify_agent_ledger/4,
    verify_agent_ledger_amount/5,
    remaining_for_agent/2,
    can_deliver/2,
    total_remaining_rwf/1,
    total_revenue_rwf/1,
    ledger_snapshot/1
]).

:- use_module(library(lists)).
:- use_module(library(http/json)).

:- dynamic account/4.         % account(AgentId, CustomerId, TargetQuotaRwf, AmountPaidRwf)
:- dynamic ledger_tx/5.       % ledger_tx(TxRef, AgentId, Channel, AmountRwf, Timestamp)

% Strict secret boundary: read exclusively from environment variables.
env_non_empty(Name) :-
    getenv(Name, Val),
    Val \== ''.

payment_mode(live_enforced) :-
    env_non_empty('MOMO_API_KEY'),
    env_non_empty('TELEGRAM_WALLET_ADDRESS'),
    !.
payment_mode(ton_live) :-
    env_non_empty('TELEGRAM_WALLET_ADDRESS'),
    !.
payment_mode(sandbox_ready).

credential_readiness(Readiness) :-
    ( env_non_empty('MOMO_API_KEY') -> MomoKey = true ; MomoKey = false ),
    ( env_non_empty('MOMO_SUBSCRIPTION_KEY') -> MomoSub = true ; MomoSub = false ),
    ( env_non_empty('MOMO_USER_ID') -> MomoUid = true ; MomoUid = false ),
    ( env_non_empty('TELEGRAM_WALLET_ADDRESS') -> TgAddr = true ; TgAddr = false ),
    ( env_non_empty('TELEGRAM_BOT_TOKEN') -> TgBot = true ; TgBot = false ),
    payment_mode(Mode),
    Readiness = _{
        mode: Mode,
        momo_api_key_set: MomoKey,
        momo_subscription_key_set: MomoSub,
        momo_user_id_set: MomoUid,
        telegram_wallet_address_set: TgAddr,
        telegram_bot_token_set: TgBot
    }.

init_agent_account(AgentId, CustomerId, TargetQuotaRwf) :-
    (   account(AgentId, _, _, _)
    ->  true
    ;   assertz(account(AgentId, CustomerId, TargetQuotaRwf, 0))
    ).

% Verify idempotent payment webhook and deduct from remaining_rwf
verify_agent_ledger(AgentId, Channel, TxRef, Result) :-
    verify_agent_ledger_amount(AgentId, Channel, TxRef, 100, Result).

verify_agent_ledger_amount(AgentId, Channel, TxRef, AmountRwf, Result) :-
    atom_string(TxAtom, TxRef),
    atom_string(ChanAtom, Channel),
    payment_mode(Mode),
    (   ledger_tx(TxAtom, _, _, _, _)
    ->  remaining_for_agent(AgentId, CurrentRem),
        Result = _{
            verified: false,
            duplicate: true,
            mode: Mode,
            tx_reference: TxRef,
            remaining_rwf: CurrentRem,
            message: "Duplicate transaction reference rejected (idempotent ledger)."
        }
    ;   AmountRwf >= 100,
        AmountRwf =< 500,
        retract(account(AgentId, CustId, TargetQuota, PrevPaid))
    ->  NewPaid is PrevPaid + AmountRwf,
        Rem is max(0, TargetQuota - NewPaid),
        get_time(Now),
        assertz(account(AgentId, CustId, TargetQuota, NewPaid)),
        assertz(ledger_tx(TxAtom, AgentId, ChanAtom, AmountRwf, Now)),
        append_ledger_entry(TxAtom, AgentId, ChanAtom, AmountRwf, Now),
        ( Rem =:= 0 -> Delivery = unlocked ; Delivery = locked ),
        Result = _{
            verified: true,
            duplicate: false,
            mode: Mode,
            agent_id: AgentId,
            customer_id: CustId,
            payment_channel: ChanAtom,
            tx_reference: TxRef,
            amount_paid_rwf: AmountRwf,
            cumulative_paid_rwf: NewPaid,
            target_quota_rwf: TargetQuota,
            remaining_rwf: Rem,
            delivery_status: Delivery
        }
    ;   Result = _{
            verified: false,
            duplicate: false,
            mode: Mode,
            message: "Invalid amount (must be 100-500 RWF) or unknown agent_id."
        }
    ).

remaining_for_agent(AgentId, Remaining) :-
    (   account(AgentId, _, Target, Paid)
    ->  Remaining is max(0, Target - Paid)
    ;   Remaining = 300
    ).

% Pay-gated delivery: only unlock when remaining_rwf is strictly 0.
can_deliver(AgentId, true) :-
    remaining_for_agent(AgentId, 0), !.
can_deliver(_, false).

total_remaining_rwf(Total) :-
    findall(Rem, (account(_, _, Target, Paid), Rem is max(0, Target - Paid)), Rems),
    sum_list(Rems, Total).

total_revenue_rwf(Total) :-
    findall(Amt, ledger_tx(_, _, _, Amt, _), Amts),
    sum_list(Amts, Total).

append_ledger_entry(TxRef, AgentId, Channel, AmountRwf, Timestamp) :-
    (   exists_directory('shards') -> true ; make_directory('shards') ),
    setup_call_cleanup(
        open('shards/ledger.jsonl', append, Stream),
        (
            json_write_dict(Stream, _{
                tx_reference: TxRef,
                agent_id: AgentId,
                channel: Channel,
                amount_rwf: AmountRwf,
                timestamp: Timestamp
            }, [width(0)]),
            nl(Stream)
        ),
        close(Stream)
    ).

ledger_snapshot(List) :-
    findall(_{
        tx_reference: TxRef,
        agent_id: AgentId,
        payment_channel: Chan,
        amount_rwf: Amt,
        timestamp: Ts
    }, ledger_tx(TxRef, AgentId, Chan, Amt, Ts), List).
