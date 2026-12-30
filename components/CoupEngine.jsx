"use client";

import { useMemo, useState } from "react";
import { COUP_ACTIONS, COUP_ROLES, actionName, getCoupAccessToken } from "@/lib/coup";
import { supabase } from "@/lib/supabase";

function InfluenceCard({ role, index, selected = false, onClick, disabled = false, small = false }) {
  const details = COUP_ROLES[role];
  if (!details) return null;

  const content = (
    <>
      <span className="absolute inset-1 rounded-[0.7rem] border border-amber-100/35" />
      <span className={`${small ? "text-2xl" : "text-4xl"} relative drop-shadow-sm`}>{details.icon}</span>
      <span className={`relative font-display font-semibold tracking-wide ${small ? "text-xs" : "text-sm"}`}>{details.title}</span>
      {!small ? <span className="relative mt-1 text-center text-[10px] leading-4 text-amber-50/80">{details.ability}</span> : null}
    </>
  );
  const className = `relative flex flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-amber-100/50 bg-gradient-to-br ${details.color} text-amber-50 shadow-lg shadow-black/15 ${
    small ? "min-h-24 p-2" : "min-h-40 p-3"
  } ${selected ? "ring-4 ring-amber-300 ring-offset-2 ring-offset-[#f3efe6]" : ""} ${
    onClick ? "cursor-pointer transition hover:-translate-y-1 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-700" : ""
  } ${disabled ? "cursor-not-allowed opacity-50" : ""}`;

  return onClick ? (
    <button type="button" className={className} onClick={onClick} disabled={disabled} aria-pressed={selected}>
      {content}
    </button>
  ) : (
    <div className={className} aria-label={details.title}>{content}</div>
  );
}

function PlayerToken({ player, active, self }) {
  return (
    <li className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition ${
      player.out
        ? "border-ink/5 bg-ink/[0.03] opacity-50"
        : active
          ? "border-amber-600/35 bg-amber-50 shadow-sm"
          : "border-ink/10 bg-white/75"
    }`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold ${
          player.out ? "bg-ink/10 text-ink/40" : active ? "bg-amber-800 text-amber-50" : "bg-ink/5 text-ink"
        }`}>
          {player.out ? "×" : player.cards}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{player.name}{self ? " · you" : ""}</p>
          <p className="text-[11px] text-ink/50">{player.out ? "Eliminated" : `${player.cards} influence${player.cards === 1 ? "" : "s"}`}</p>
        </div>
      </div>
      <span className="shrink-0 rounded-lg bg-[#f4eddb] px-2.5 py-1 font-mono text-sm font-bold text-amber-950">
        {player.out ? "—" : `${player.coins} ◈`}
      </span>
    </li>
  );
}

export default function CoupEngine({ room, playerId, playerState, view, onViewChange }) {
  const [pendingAction, setPendingAction] = useState("");
  const [exchangeSelection, setExchangeSelection] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const state = view?.state || room?.coup_state;
  const hand = view?.hand || [];
  const exchangeCards = view?.exchange || [];
  const players = state?.players || [];
  const me = players.find((player) => player.id === playerId);
  const activePlayer = players[state?.turn_index] || null;
  const action = state?.action;
  const accessToken = getCoupAccessToken(room.id, playerId);
  const isSpectator = Boolean(playerState?.is_spectator || me?.out);
  const currentResponder = state?.responders?.[state?.response_index];
  const gameFinished = room.status === "finished" || state?.phase === "finished";
  const canRespond = !gameFinished && !isSpectator && currentResponder === playerId;
  const canAct = !gameFinished && !isSpectator && state?.phase === "action" && activePlayer?.id === playerId;
  const forcedCoup = (me?.coins || 0) >= 10;
  const targets = players.filter((player) => !player.out && player.id !== playerId);
  const turnLabel = useMemo(() => {
    if (!activePlayer) return "";
    return activePlayer.id === playerId ? "Your move" : `${activePlayer.name}'s move`;
  }, [activePlayer, playerId]);

  async function refresh() {
    const { data, error: fetchError } = await supabase.rpc("coup_get_state", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_access_token: accessToken,
    });
    if (fetchError) throw fetchError;
    onViewChange(data);
  }

  async function runCommand(command, params) {
    setBusy(true);
    setError("");
    try {
      const { error: commandError } = await supabase.rpc(command, {
        ...params,
        p_access_token: accessToken,
      });
      if (commandError) throw commandError;
      setPendingAction("");
      setExchangeSelection([]);
      await refresh();
    } catch (commandError) {
      setError(commandError.message || "The move could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function chooseAction(actionId) {
    if (["coup", "assassinate", "steal"].includes(actionId)) {
      setPendingAction(actionId);
      setError("");
      return;
    }
    runCommand("coup_take_action", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_action: actionId,
      p_target: null,
    });
  }

  function targetAction(targetId) {
    runCommand("coup_take_action", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_action: pendingAction,
      p_target: targetId,
    });
  }

  function respond(response, role = null) {
    runCommand("coup_respond", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_response: response,
      p_role: role,
    });
  }

  function loseInfluence(role) {
    runCommand("coup_lose_influence", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_card: role,
    });
  }

  function toggleExchange(index) {
    setExchangeSelection((selected) =>
      selected.includes(index)
        ? selected.filter((item) => item !== index)
        : selected.length < 2
          ? [...selected, index]
          : selected
    );
  }

  function confirmExchange() {
    runCommand("coup_exchange", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_cards: exchangeSelection.map((index) => [...hand, ...exchangeCards][index]),
    });
  }

  if (!state || (!me && !isSpectator)) {
    return <div className="w-full rounded-2xl bg-white/80 p-6 text-sm text-ink/55">Preparing the court…</div>;
  }

  const responderName = players.find((player) => player.id === currentResponder)?.name || "another player";

  return (
    <div className="w-full max-w-4xl">
      <section className="overflow-hidden rounded-2xl border border-amber-900/15 bg-[#211b15] text-amber-50 shadow-xl shadow-amber-950/10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 sm:px-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-amber-300/75">The royal court · Coup</p>
            <h2 className="mt-1 font-display text-2xl">
              {gameFinished ? state.phase === "finished" ? "A new ruler rises" : "The host ended the game" : turnLabel}
            </h2>
          </div>
          <div className="rounded-lg border border-amber-100/15 bg-white/5 px-3 py-2 text-right">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-100/50">Room</p>
            <p className="font-mono text-sm font-bold tracking-[0.2em]">{room.code}</p>
          </div>
        </div>

        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/50">The table</p>
                <p className="mt-1 text-xs text-amber-50/65">Coins and influence are public. Your cards are not.</p>
              </div>
              <span className="rounded-full bg-amber-100/10 px-3 py-1 text-xs font-semibold text-amber-100">
                {players.filter((player) => !player.out).length} standing
              </span>
            </div>
            <ol className="flex flex-col gap-2">
              {players.map((player, index) => (
                <PlayerToken
                  key={player.id}
                  player={player}
                  self={player.id === playerId}
                  active={!gameFinished && activePlayer?.id === player.id}
                />
              ))}
            </ol>

            {gameFinished ? (
              <div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-100/10 p-4">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-200/65">
                  {state.phase === "finished" ? "The last influence" : "Court adjourned"}
                </p>
                <p className="mt-1 font-display text-2xl text-amber-100">
                  {state.phase === "finished" ? `${state.winner || "No one"} wins` : "The game has ended."}
                </p>
              </div>
            ) : null}

            {state.history?.length ? (
              <div className="mt-5">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-amber-100/40">Court record</p>
                <ol className="max-h-36 space-y-1 overflow-y-auto pr-1">
                  {[...state.history].reverse().map((entry, index) => (
                    <li key={`${entry.at}-${index}`} className="text-xs leading-5 text-amber-50/70">{entry.message}</li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-amber-100/10 bg-[#f3efe6] p-4 text-ink sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-900/55">Your influence</p>
                <p className="mt-1 text-sm text-ink/60">
                  {isSpectator
                    ? me?.out ? "You have been eliminated." : "You are watching this game."
                    : `${me.coins} coins · ${me.cards} card${me.cards === 1 ? "" : "s"} left`}
                </p>
              </div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-900/50">5 characters</span>
            </div>

            {isSpectator ? (
              <div className="mt-4 rounded-xl bg-white/70 p-4 text-sm leading-6 text-ink/65">
                You joined after the deal. Follow the court record and watch the surviving players battle for the throne.
              </div>
            ) : state.phase === "exchange" && action?.actor === playerId ? (
              <>
                <p className="mt-3 text-sm leading-5 text-ink/65">Choose two cards to keep. The rest return to the deck.</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  {[...hand, ...exchangeCards].map((role, index) => (
                    <InfluenceCard
                      key={`${role}-${index}`}
                      role={role}
                      index={index}
                      selected={exchangeSelection.includes(index)}
                      onClick={() => toggleExchange(index)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || exchangeSelection.length !== 2}
                  onClick={confirmExchange}
                  className="mt-4 w-full rounded-xl bg-amber-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Keep two cards
                </button>
              </>
            ) : state.phase === "lose_influence" && state.pending_loss === playerId ? (
              <>
                <p className="mt-3 text-sm leading-5 text-ink/65">Choose one influence to reveal. Your revealed card is gone for good.</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  {hand.map((role, index) => (
                    <InfluenceCard key={`${role}-${index}`} role={role} onClick={() => loseInfluence(role)} disabled={busy} />
                  ))}
                </div>
              </>
            ) : ["challenge", "block", "block_challenge"].includes(state.phase) ? (
              <div className="mt-4">
                <div className="rounded-xl border border-amber-900/10 bg-white/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-900/55">
                    {state.phase === "challenge" ? "Claim under oath" : state.phase === "block" ? "An opening to block" : "Challenge the block"}
                  </p>
                  <p className="mt-1 font-display text-lg text-ink">
                    {state.phase === "challenge"
                      ? `${players.find((player) => player.id === action?.actor)?.name} claims ${action?.claim}.`
                      : state.phase === "block"
                        ? `${actionName(action?.type)} can be stopped.`
                        : `${players.find((player) => player.id === action?.blocker)?.name} claims ${action?.block_claim}.`}
                  </p>
                  <p className="mt-1 text-xs text-ink/55">
                    {canRespond ? "You have the floor." : `Waiting for ${responderName}…`}
                  </p>
                </div>
                {canRespond ? (
                  <div className="mt-3 flex flex-col gap-2">
                    {state.phase === "block" ? (
                      <>
                        {action.block_roles.map((role) => (
                          <button key={role} type="button" disabled={busy} onClick={() => respond("block", role)}
                            className="rounded-xl border border-amber-900/20 bg-white px-4 py-3 text-left text-sm font-semibold text-ink hover:border-amber-800 hover:bg-amber-50 disabled:opacity-50">
                            Claim {role} · block {actionName(action.type).toLowerCase()}
                          </button>
                        ))}
                        <button type="button" disabled={busy} onClick={() => respond("pass")}
                          className="rounded-xl bg-amber-900 px-4 py-3 text-sm font-bold text-white hover:bg-amber-800 disabled:opacity-50">
                          Let it happen
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={busy} onClick={() => respond("challenge")}
                          className="rounded-xl bg-rose-800 px-4 py-3 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                          Challenge the claim
                        </button>
                        <button type="button" disabled={busy} onClick={() => respond("pass")}
                          className="rounded-xl border border-ink/15 bg-white px-4 py-3 text-sm font-semibold text-ink hover:bg-amber-50 disabled:opacity-50">
                          Accept & pass
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
              </div>
            ) : state.phase === "action" && canAct ? (
              <>
                <p className="mt-3 text-sm leading-5 text-ink/65">
                  {forcedCoup ? "You have 10 or more coins. A coup is mandatory." : "Choose an action. A bold claim may be challenged."}
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {COUP_ACTIONS.map((option) => {
                    const unavailable =
                      (forcedCoup && option.id !== "coup") ||
                      (option.id === "coup" && me.coins < 7) ||
                      (option.id === "assassinate" && me.coins < 3);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={busy || unavailable}
                        onClick={() => chooseAction(option.id)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                          option.id === "coup"
                            ? "border-rose-900/20 bg-rose-50 hover:border-rose-800"
                            : "border-ink/10 bg-white hover:border-amber-800/50 hover:bg-amber-50"
                        } disabled:cursor-not-allowed disabled:opacity-40`}
                      >
                        <span className="text-sm font-bold text-ink">{option.name}</span>
                        <span className="text-right text-[10px] text-ink/50">{option.detail}</span>
                      </button>
                    );
                  })}
                </div>
                {pendingAction ? (
                  <div className="mt-3 rounded-xl border border-amber-900/15 bg-amber-50 p-3">
                    <p className="text-sm font-semibold text-ink">Choose who to target with {actionName(pendingAction)}.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {targets.map((player) => (
                        <button key={player.id} type="button" disabled={busy} onClick={() => targetAction(player.id)}
                          className="rounded-lg border border-amber-900/20 bg-white px-3 py-2 text-sm font-semibold hover:bg-amber-100 disabled:opacity-50">
                          {player.name}
                        </button>
                      ))}
                      <button type="button" onClick={() => setPendingAction("")} className="px-2 text-sm text-ink/55 underline">Cancel</button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="mt-4 rounded-xl bg-white/70 p-4 text-sm leading-6 text-ink/60">
                {state.phase === "action"
                  ? `${activePlayer?.name || "A player"} is deciding what the court will believe.`
                  : state.phase === "lose_influence"
                    ? `${players.find((player) => player.id === state.pending_loss)?.name || "A player"} must choose an influence to reveal.`
                    : `${actionName(action?.type)} is resolving…`}
              </div>
            )}

            {!isSpectator &&
            hand.length &&
            !(state.phase === "exchange" && action?.actor === playerId) &&
            !(state.phase === "lose_influence" && state.pending_loss === playerId) ? (
              <div className="mt-5 border-t border-ink/10 pt-4">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-ink/45">
                  {state.phase === "lose_influence" && state.pending_loss === playerId ? "Select a card above" : "Keep your cards secret"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {hand.map((role, index) => (
                    <InfluenceCard key={`${role}-${index}`} role={role} small />
                  ))}
                </div>
              </div>
            ) : null}
            {error ? <p className="mt-3 rounded-lg bg-rose-100 px-3 py-2 text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
          </div>
        </div>
      </section>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-ink/50">
        <span>3–6 players · 15 influence cards · two hidden cards each</span>
        <span>At 10 coins, a coup is compulsory.</span>
      </div>
      <details className="mt-3 rounded-xl border border-ink/10 bg-white/70 px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-ink">Quick rules & character powers</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900">On your turn</h3>
            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-ink/65">
              <li><strong>Income:</strong> take 1 coin. Cannot be challenged or blocked.</li>
              <li><strong>Foreign Aid:</strong> take 2 coins. The Duke may block it.</li>
              <li><strong>Coup:</strong> pay 7 coins; target loses an influence. Cannot be blocked or challenged.</li>
              <li><strong>Assassinate:</strong> pay 3 coins; target may block with the Contessa.</li>
              <li>Tax, steal, and exchange may be challenged. A challenge loser reveals one card.</li>
              <li>At 10 or more coins when your turn begins, you must coup.</li>
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900">The five characters</h3>
            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-ink/65">
              {Object.entries(COUP_ROLES).map(([role, details]) => (
                <li key={role}><strong>{role}:</strong> {details.ability}.</li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}
