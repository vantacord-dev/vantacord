// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from naystie/vc-voiceLeveler (https://github.com/naystie/vc-voiceLeveler) leveler.ts at d17aba2
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Naystie
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const TICK_MS = 250;
export const COOLDOWN_MS = 15_000;
export const FOCUS_HOLD_MS = 1500;

const SECOND = 1000 / TICK_MS;
const SPEECH_SAMPLES = 60 * SECOND;
const MIN_UTTERANCE = 3;
const MAX_UTTERANCE = 10 * SECOND;
const FLOOR_DB = -40;
export const AUDIBLE = 10 ** (FLOOR_DB / 20);
const ACTIVE_MARGIN_DB = 15.9;
const REFERENCE_DB = -9;
const TOLERANCE_DB = 3;
const ATTACK_DB = 6;
const RELEASE_DB = 1.5;
const SURGE_SAMPLES = 4;
const HEADROOM_DB = 10;
const HEADROOM_MIN_DB = 6;
const HEADROOM_MAX_DB = HEADROOM_DB;
const HEADROOM_ABOVE_DB = 3;
const HEADROOM_SHARE = 0.98;
const HEADROOM_SAMPLES = 2 * 60 * SECOND;
const HEADROOM_LEARN = 10 * SECOND;
const ONSET_DB = 6;
const UNSURE_BOOST_DB = 6;

const BLOCK_SAMPLES = 2.5 * SECOND;
const MIN_LISTEN = 8 * SECOND;
const MAX_LISTEN = 20 * SECOND;
const SURE_DB = TOLERANCE_DB / 2;
const MIN_SPREAD_DB = 4;
const PRIOR_DB = 2;
const PRIOR_HALF_LIFE = 7 * 24 * 60 * 60 * 1000;

const LOSS_LIMIT = 0.1;

const CHANGE_SAMPLES = 7.5 * SECOND;
const CHANGE_SLACK_DB = 3;
const CHANGE_LIMIT_DB = 9;

const FLAT_SAMPLES = 4 * SECOND;
const FLAT_DB = 4;
const NOISE_WINDOW_MS = 60_000;
const NOISE_ON = 30 * SECOND;
const NOISE_OFF = 15 * SECOND;
const NOISE_BELOW_DB = 12;
const OPEN_ON = 15 * SECOND;
const OPEN_OFF = 8 * SECOND;
const PAUSE_SAMPLES = SECOND;
const OPEN_DB = 6;

const FOCUS_DB = 10;
const CROWD_SMOOTHING = TICK_MS / 2000;
const CROWD_GAP = 2;
const CROWD_KEEP = 50;
const CROWD_SHARE = 0.9;
const CROWD_MIN_RUN = 2 * SECOND;
const CROWD_MAX_RUN = 5 * SECOND;
const CROWD_START = 1.5;
const CROWD_DB = 6;
const CROWD_MAX_DB = 8;

export type Noise = "noise" | "open" | null;

export interface Memory {
    loudness: number;
    at: number;
}

export interface Limits {
    level: number;
    minVolume: number;
    maxVolume: number;
    shout: boolean;
}

export interface Crowd {
    level: number;
    need: number;
    runs: Map<string, { length: number; gap: number; }>;
    stretches: number[];
}

export interface Decision {
    volume: number;
    gain: number;
}

interface Utterance {
    squares: number[];
    at: number;
}

interface Heard {
    at: number;
    length: number;
    flat: boolean;
    idle: number;
}

export interface Speaker {
    current: number[];
    recent: number[];
    run: number;
    peaks: number[];
    headroom: number;
    confirmed: boolean;
    sent: number | null;
    utterances: Utterance[];
    heard: Heard[];
    prior: { level: number; weight: number; } | null;
    level: number | null;
    ready: boolean;
    relearning: boolean;
    noise: Noise;
    noiseLevel: number;
    block: number[];
    blockBase: number | null;
    blockSince: number;
    up: number;
    down: number;
    upSince: number;
    downSince: number;
    concealed: number;
    decoded: number;
    gain: number;
    volume: number | null;
    changedAt: number;
}

export function toSlider(amplitude: number) {
    if (amplitude <= 0) return 0;

    const ratio = amplitude / 100;
    return 100 * (ratio < 1 ? ratio ** (1 / 2.8) : 20 * Math.log10(ratio) / 6 + 1);
}

export function fromSlider(slider: number) {
    if (slider <= 0) return 0;

    const ratio = slider / 100;
    return 100 * (ratio < 1 ? ratio ** 2.8 : 10 ** ((ratio - 1) * 6 / 20));
}

function gainOf(volume: number) {
    return 20 * Math.log10(volume / 100);
}

const toDb = (square: number) => 10 * Math.log10(square);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function deviation(values: number[]) {
    const mean = sum(values) / values.length;
    return Math.sqrt(sum(values.map(value => (value - mean) ** 2)) / values.length);
}

function rms(squares: number[]) {
    return toDb(sum(squares) / squares.length);
}

// how loud someone is while actually talking like itu p.56 so pauses and quiet trailing bits don't pull it down
function activeLevel(squares: number[]) {
    let level = rms(squares);

    for (let i = 0; i < 10; i++) {
        const threshold = 10 ** ((level - ACTIVE_MARGIN_DB) / 10);
        const next = rms(squares.filter(square => square > threshold));
        if (next - level < 0.01) return next;

        level = next;
    }

    return level;
}

function measure(squares: number[]) {
    const blocks: number[] = [];
    for (let i = 0; i + BLOCK_SAMPLES <= squares.length; i += BLOCK_SAMPLES) blocks.push(activeLevel(squares.slice(i, i + BLOCK_SAMPLES)));

    const count = blocks.length;
    const error = count >= 2 ? deviation(blocks) / Math.sqrt(count) : Infinity;
    // two or three blocks can agree by luck, so their spread alone can't outweigh what we remembered
    const spread = count >= 2 ? Math.max(deviation(blocks) * Math.sqrt(count / (count - 1)), MIN_SPREAD_DB) : Infinity;

    return {
        level: activeLevel(squares),
        sure: squares.length >= MAX_LISTEN || squares.length >= MIN_LISTEN && error <= SURE_DB,
        weight: count / spread ** 2
    };
}

function estimate(speaker: Speaker) {
    const { prior, utterances } = speaker;
    const fresh = utterances.length ? measure(utterances.flatMap(({ squares }) => squares)) : null;

    if (fresh && prior) speaker.level = (fresh.weight * fresh.level + prior.weight * prior.level) / (fresh.weight + prior.weight);
    else speaker.level = fresh?.level ?? prior?.level ?? null;

    if (!fresh?.sure) {
        // after a mic change the old level is wrong, so even a rough new one is better
        speaker.ready = prior != null || speaker.relearning;
        return null;
    }

    speaker.ready = true;
    speaker.confirmed = true;
    speaker.relearning = false;
    return fresh.level;
}

export function createSpeaker(memory: Memory | undefined, volume: number, now: number): Speaker {
    const speaker: Speaker = {
        current: [],
        recent: [],
        run: 0,
        peaks: [],
        headroom: HEADROOM_DB,
        confirmed: false,
        sent: null,
        utterances: [],
        heard: [],
        prior: memory ? { level: memory.loudness, weight: 0.5 ** ((now - memory.at) / PRIOR_HALF_LIFE) / PRIOR_DB ** 2 } : null,
        level: null,
        ready: false,
        relearning: false,
        noise: null,
        noiseLevel: -Infinity,
        block: [],
        blockBase: null,
        blockSince: 0,
        up: 0,
        down: 0,
        upSince: 0,
        downSince: 0,
        concealed: NaN,
        decoded: NaN,
        gain: gainOf(volume),
        volume: null,
        changedAt: 0
    };

    estimate(speaker);
    return speaker;
}

function detectChange(speaker: Speaker, squares: number[], now: number) {
    if (!speaker.block.length) {
        if (speaker.up === 0 && speaker.down === 0) speaker.blockBase = speaker.ready ? speaker.level : null;
        speaker.blockSince = now;
    }

    speaker.block.push(...squares);
    if (speaker.block.length < CHANGE_SAMPLES) return;

    const level = activeLevel(speaker.block);
    const { blockBase: base, blockSince: since } = speaker;
    speaker.block = [];
    if (base == null) return;

    if (speaker.up === 0) speaker.upSince = since;
    if (speaker.down === 0) speaker.downSince = since;
    speaker.up = Math.max(0, speaker.up + level - base - CHANGE_SLACK_DB);
    speaker.down = Math.max(0, speaker.down + base - level - CHANGE_SLACK_DB);

    const start = speaker.up > CHANGE_LIMIT_DB ? speaker.upSince : speaker.down > CHANGE_LIMIT_DB ? speaker.downSince : null;
    if (start == null) return;

    speaker.utterances = speaker.utterances.filter(({ at }) => at >= start);
    speaker.prior = null;
    speaker.up = speaker.down = 0;
    speaker.relearning = true;
    speaker.confirmed = false;
    speaker.changedAt = 0;
}

// an open mic keeps sending while they make no sound; someone talking for a long time only pauses briefly
function idleOf(squares: number[]) {
    let idle = 0, run = 0;
    for (const square of squares) {
        run = square < AUDIBLE ** 2 ? run + 1 : 0;
        if (run > PAUSE_SAMPLES) idle++;
    }
    return idle;
}

function noiseOf({ heard, noise }: Speaker): Noise {
    let idle = 0, flat = 0;
    for (const entry of heard) {
        idle += entry.idle;
        if (entry.flat) flat += entry.length;
    }

    if (flat >= (noise === "noise" ? NOISE_OFF : NOISE_ON)) return "noise";
    if (idle >= (noise === "open" ? OPEN_OFF : OPEN_ON)) return "open";
    return null;
}

function finish(speaker: Speaker, now: number) {
    const squares = speaker.current;
    speaker.current = [];

    const level = activeLevel(squares);
    const loud = squares.length >= MIN_UTTERANCE && level >= FLOOR_DB;
    const flat = loud && squares.length >= FLAT_SAMPLES && deviation(squares.map(toDb)) < FLAT_DB;

    speaker.heard.push({ at: now, length: squares.length, flat, idle: idleOf(squares) });
    if (flat) speaker.noiseLevel = level;
    if (!loud || flat || speaker.noise === "open") return null;

    speaker.utterances.push({ squares, at: now });
    let samples = sum(speaker.utterances.map(({ squares }) => squares.length));
    while (samples > SPEECH_SAMPLES) samples -= speaker.utterances.shift()!.squares.length;

    detectChange(speaker, squares, now);
    const learned = estimate(speaker);
    if (speaker.ready && speaker.level != null) learnRange(speaker, squares, speaker.level);
    return learned;
}

// how far above their usual level someone's loudest second normally goes, so the shout limit fits each voice
function learnRange(speaker: Speaker, squares: number[], level: number) {
    const { peaks } = speaker;
    for (let i = 0; i + SURGE_SAMPLES <= squares.length; i += SURGE_SAMPLES) peaks.push(rms(squares.slice(i, i + SURGE_SAMPLES)) - level);
    while (peaks.length > HEADROOM_SAMPLES / SURGE_SAMPLES) peaks.shift();
    if (peaks.length < HEADROOM_LEARN / SURGE_SAMPLES) return;

    const sorted = peaks.toSorted((a, b) => a - b);
    const usual = sorted[Math.floor((sorted.length - 1) * HEADROOM_SHARE)];
    speaker.headroom = Math.min(HEADROOM_MAX_DB, Math.max(HEADROOM_MIN_DB, usual + HEADROOM_ABOVE_DB));
}

export function hear(speaker: Speaker, level: number | null, now: number, concealed = NaN, decoded = NaN) {
    const lost = concealed - speaker.concealed;
    const played = decoded - speaker.decoded;
    speaker.concealed = concealed;
    speaker.decoded = decoded;

    if (lost > 0 && played >= 0 && lost >= LOSS_LIMIT * (lost + played)) return null;

    while (speaker.heard.length && now - speaker.heard[0].at >= NOISE_WINDOW_MS) speaker.heard.shift();
    speaker.noise = noiseOf(speaker);

    if (level == null) {
        speaker.recent = [];
        speaker.run = 0;
        return speaker.current.length ? finish(speaker, now) : null;
    }

    // long talking is cut into 10 s pieces for learning, but the limits look at the talking itself
    const square = level * level;
    speaker.current.push(square);
    speaker.recent.push(square);
    if (speaker.recent.length > FLAT_SAMPLES) speaker.recent.shift();
    speaker.run++;

    return speaker.current.length >= MAX_UTTERANCE ? finish(speaker, now) : null;
}

// until their speech backs up what we remembered, don't turn anyone up much past their own volume
export function boostCap(speaker: Speaker, saved: number) {
    return speaker.confirmed ? Infinity : saved * 10 ** (UNSURE_BOOST_DB / 20);
}

export function volumeFor(measured: number, { level, minVolume, maxVolume }: Limits, cap = Infinity): Decision {
    const target = REFERENCE_DB + gainOf(level);
    const volume = Math.min(maxVolume, cap, Math.max(minVolume, 100 * 10 ** ((target - measured) / 20)));

    return { volume, gain: gainOf(volume) };
}

export function decide(measured: number, limits: Limits, gain: number, cap = Infinity) {
    const decision = volumeFor(measured, limits, cap);
    return Math.abs(decision.gain - gain) >= TOLERANCE_DB ? decision : null;
}

export function shape(speaker: Speaker, volume: number, saved: number, { level, minVolume, shout }: Limits, duck: number) {
    const target = REFERENCE_DB + gainOf(level);
    const fit = (loudness: number) => 100 * 10 ** ((target - loudness) / 20);
    const { recent, run, noise, headroom } = speaker;

    let next = volume;
    if (shout && recent.length) {
        const cap = fit(rms(recent.slice(-SURGE_SAMPLES)) - headroom);
        // one tick could be a click, unless it's far too loud
        if (recent.length >= 2 || cap < next * 10 ** (-ONSET_DB / 20)) next = Math.min(next, cap);
    }
    if (noise === "open") next = Math.min(next, saved) * 10 ** (-OPEN_DB / 20);

    const talking = run >= 1.5 * SECOND && deviation(recent.map(toDb)) >= FLAT_DB;
    if (noise === "noise" && !talking) next = Math.min(next, saved, fit(speaker.noiseLevel + NOISE_BELOW_DB));

    return Math.max(Math.min(minVolume, volume), next * 10 ** (-duck / 20));
}

export function createCrowd(): Crowd {
    return { level: 0, need: CROWD_MAX_RUN, runs: new Map(), stretches: [] };
}

// someone only counts once they've talked longer than most stretches in this call, so laughs and quick replies over someone don't
export function hearCrowd(crowd: Crowd, voices: Map<string, boolean>) {
    let talking = 0;

    for (const [userId, on] of voices) {
        const run = crowd.runs.get(userId) ?? { length: 0, gap: 0 };
        crowd.runs.set(userId, run);

        if (on) {
            run.length += run.gap + 1;
            run.gap = 0;
        } else if (run.length && ++run.gap > CROWD_GAP) {
            crowd.stretches.push(run.length);
            if (crowd.stretches.length > CROWD_KEEP) crowd.stretches.shift();
            run.length = run.gap = 0;

            if (crowd.stretches.length >= 10) {
                const sorted = crowd.stretches.toSorted((a, b) => a - b);
                crowd.need = Math.min(CROWD_MAX_RUN, Math.max(CROWD_MIN_RUN, sorted[Math.floor(sorted.length * CROWD_SHARE)]));
            }
        }

        if (run.length >= crowd.need) talking++;
    }

    for (const userId of crowd.runs.keys()) {
        if (!voices.has(userId)) crowd.runs.delete(userId);
    }

    crowd.level += (talking - crowd.level) * CROWD_SMOOTHING;
}

export function duckFor(focused: boolean, focusTalking: boolean, crowd: number) {
    if (focused) return 0;

    const crowdDb = Math.min(CROWD_MAX_DB, Math.max(0, CROWD_DB * (crowd - CROWD_START)));
    return Math.max(focusTalking ? FOCUS_DB : 0, crowdDb);
}

export function ramp(from: number, to: number) {
    if (from < 1) return Math.min(to, 1);

    const step = 20 * Math.log10(to / from);
    const max = step < 0 ? ATTACK_DB : RELEASE_DB;
    if (Math.abs(step) <= max) return to;

    return from * 10 ** (Math.sign(step) * max / 20);
}
