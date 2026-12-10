/*
 * GameTime, a Vencord plugin
 * Copyright (c) 2026 lucas.vmm
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import * as DataStore from "@api/DataStore";
import { classNameFactory } from "@utils/css";
import definePlugin from "@utils/types";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, RunningGameStore, useEffect, useState } from "@webpack/common";

export const AUTHOR = { name: "lucas.vmm", id: 418195992605884427n };

const KEY = "GameTime_v1";
const TICK_MS = 15_000;
const cl = classNameFactory("vc-gt-");

interface Data {
    /** "YYYY-MM-DD" -> game name -> ms */
    days: Record<string, Record<string, number>>;
    /** game name -> last time played */
    lastPlayed: Record<string, number>;
}

let data: Data = { days: {}, lastPlayed: {} };
let lastTick = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function fmt(ms: number) {
    const m = Math.floor(ms / 60_000);
    const h = Math.floor(m / 60);
    return h ? `${h}h ${m % 60}m` : `${m}m`;
}

function currentGame(): string | undefined {
    const game = RunningGameStore.getVisibleGame() as any;
    return game?.name;
}

async function tick() {
    const now = Date.now();
    const elapsed = Math.min(now - lastTick, TICK_MS * 2);
    lastTick = now;

    const game = currentGame();
    if (!game) return;
    const today = (data.days[dayKey()] ??= {});
    today[game] = (today[game] ?? 0) + elapsed;
    data.lastPlayed[game] = now;
    await DataStore.set(KEY, data);
}

function totals(days?: number) {
    const out: Record<string, number> = {};
    const keys = days === undefined
        ? Object.keys(data.days)
        : Array.from({ length: days }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - i);
            return dayKey(d);
        });
    for (const k of keys)
        for (const [g, ms] of Object.entries(data.days[k] ?? {})) out[g] = (out[g] ?? 0) + ms;
    return Object.entries(out).sort((a, b) => b[1] - a[1]);
}

const sum = (rows: [string, number][]) => rows.reduce((a, [, ms]) => a + ms, 0);

function Top({ title, rows }: { title: string; rows: [string, number][]; }) {
    const max = rows[0]?.[1] ?? 1;
    return (
        <section className={cl("section")}>
            <h3 className={cl("title")}>{title}</h3>
            {rows.length === 0 && <p className={cl("note")}>Nothing yet. Go play something!</p>}
            {rows.map(([name, ms]) => (
                <div key={name} className={cl("row")} title={data.lastPlayed[name] ? `Last played ${new Date(data.lastPlayed[name]).toLocaleString()}` : undefined}>
                    <span className={cl("name")}>{name}</span>
                    <div className={cl("track")}><div className={cl("fill")} style={{ width: `${(ms / max) * 100}%` }} /></div>
                    <span className={cl("value")}>{fmt(ms)}</span>
                </div>
            ))}
        </section>
    );
}

function GameTimeModal({ modalProps }: { modalProps: RenderModalProps; }) {
    const [, refresh] = useState(0);
    useEffect(() => {
        const id = setInterval(() => refresh(n => n + 1), TICK_MS);
        return () => clearInterval(id);
    }, []);

    const last14 = Array.from({ length: 14 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (13 - i));
        return [d, Object.values(data.days[dayKey(d)] ?? {}).reduce((a, b) => a + b, 0)] as const;
    });
    const maxDay = Math.max(1, ...last14.map(([, ms]) => ms));
    const playing = currentGame();

    return (
        <Modal {...modalProps} size="md" title="Game Time" subtitle={playing ? `Now playing: ${playing}` : "Time spent in games Discord detects, counted on this computer."}
            actions={[{ text: "Close", variant: "primary", onClick: modalProps.onClose }]}>
            <div className={cl("content")}>
                <div className={cl("stats")}>
                    {([["Today", sum(totals(1))], ["Last 7 days", sum(totals(7))], ["Last 30 days", sum(totals(30))], ["All time", sum(totals())]] as const).map(([label, ms]) => (
                        <div key={label} className={cl("stat")}>
                            <span className={cl("stat-value")}>{fmt(ms)}</span>
                            <span className={cl("stat-label")}>{label}</span>
                        </div>
                    ))}
                </div>
                <section className={cl("section")}>
                    <h3 className={cl("title")}>Last 14 days</h3>
                    <div className={cl("chart")}>
                        {last14.map(([d, ms]) => (
                            <div key={dayKey(d)} className={cl("col")} title={`${d.toLocaleDateString()}: ${fmt(ms)}`}>
                                <div className={cl("bar")} style={{ height: `${(ms / maxDay) * 100}%` }} />
                                <span className={cl("day")}>{d.getDate()}</span>
                            </div>
                        ))}
                    </div>
                </section>
                <Top title="This week" rows={totals(7).slice(0, 5)} />
                <Top title="All time" rows={totals().slice(0, 10)} />
            </div>
        </Modal>
    );
}

export const openGameTime = () => openModal(props => <GameTimeModal modalProps={props} />);

export default definePlugin({
    name: "GameTime",
    description: "Counts how long you play each game, per day and week, with a 14-day chart. Open it with /gametime.",
    tags: ["Activity", "Utility"],
    authors: [AUTHOR],
    searchTerms: ["game", "playtime", "hours", "stats", "statistics"],

    toolboxActions: { "Game Time": openGameTime },
    commands: [{
        name: "gametime",
        description: "Show how long you've played each game",
        execute: () => { openGameTime(); }
    }],

    async start() {
        data = (await DataStore.get<Data>(KEY)) ?? { days: {}, lastPlayed: {} };
        lastTick = Date.now();
        timer = setInterval(() => void tick(), TICK_MS);
    },

    stop() {
        clearInterval(timer);
    }
});
