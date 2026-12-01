import { app } from "../../scripts/app.js";

const NODE_TYPE = "SlartiMultiplePrompt";
// The parts dropdown and the per-gap dropdowns (parts.gap_1, parts.gap_2, ...).
const DYNAMIC_COMBO = /^parts(\.gap_\d+)?$/;
const NEW_NODE_DEFAULTS = { parts: "1" };
const CONTROL_PROP = "seed_control_when_on";

const findWidget = (node, name) => node.widgets?.find((w) => w.name === name);

// Tint layered over the theme's input background, so it works in dark and light themes.
const INSERT_TINT = "rgba(70, 130, 180, 0.30)";
// Insert fields: insert_top, insert_bottom and the extra inserts g<gap>_<k>.
const INSERT_FIELD = /\.(insert_(top|bottom)|g\d+_\d+)$/;
const PART_FIELD = /\.part_\d+$/;
// Part fields are generous. A connected insert shrinks to a thin bar, so each
// input dot keeps its own row and the inserts stay apart.
const PART_HEIGHT = 110;
const INSERT_HEIGHT = 36;
const LINKED_INSERT_HEIGHT = 24;
// The frontend adds 4 px spacing to each widget slot, so a field of height h needs a reserved height of h + 16.
const DOM_LAYOUT_EXTRA = 16;
const reservedHeight = (h) => (h > 0 ? h + DOM_LAYOUT_EXTRA : 0);

function colorInserts(node) {
    for (const w of node.widgets ?? []) {
        if (!INSERT_FIELD.test(w?.name ?? "")) continue;
        const el = w.element ?? w.inputEl;
        if (!el?.style || el.__slartiTinted) continue;
        el.__slartiTinted = true;
        el.style.backgroundImage = `linear-gradient(${INSERT_TINT}, ${INSERT_TINT})`;
    }
}

function linkedNames(node) {
    const names = new Set();
    for (const input of node.inputs ?? []) {
        if (input?.link != null && input.widget?.name) names.add(input.widget.name);
    }
    return names;
}

// Sizes the text fields: parts get PART_HEIGHT, inserts INSERT_HEIGHT, and an
// insert that is fed from a link becomes a thin bar (LINKED_INSERT_HEIGHT).
// Inserts are numbered "Insert 1", "Insert 2", ... from top to bottom.
// Insert widgets in top-to-bottom order, mapped to their number (1, 2, 3, ...).
function insertNumbers(node) {
    const numbers = new Map();
    for (const w of node.widgets ?? []) {
        if (INSERT_FIELD.test(w?.name ?? "")) numbers.set(w.name, numbers.size + 1);
    }
    return numbers;
}

function sizeFields(node) {
    const linked = linkedNames(node);
    const numbers = insertNumbers(node);
    let changed = false;
    for (const w of node.widgets ?? []) {
        const name = w?.name ?? "";
        const isInsert = INSERT_FIELD.test(name);
        if (!isInsert && !PART_FIELD.test(name)) continue;
        const isLinked = isInsert && linked.has(name);
        const height = isLinked ? LINKED_INSERT_HEIGHT : isInsert ? INSERT_HEIGHT : PART_HEIGHT;
        if (w.__slartiHeight !== height) changed = true;
        w.__slartiHeight = height;
        if (!w.__slartiSized) {
            w.__slartiSized = true;
            const widget = w;
            // The frontend draws a DOM widget's frame 20 px smaller than its slot (10 px inset top and
            // bottom), so the slot must be the field height + 20. computeSize takes precedence over
            // computeLayoutSize when the frontend arranges widgets, so both return the reserved height.
            const reserved = () => reservedHeight(widget.__slartiHeight);
            widget.computeLayoutSize = () => ({ minHeight: reserved(), maxHeight: reserved(), minWidth: 0 });
            widget.computeSize = (width) => [width, reserved()];
        }
        const el = w.element ?? w.inputEl;
        if (el?.style) {
            el.style.display = "";
            // Padding and the theme's min-height must not make the field taller than the layout reserves.
            el.style.boxSizing = "border-box";
            el.style.minHeight = `${height}px`;
            el.style.height = `${height}px`;
            el.readOnly = isLinked;
            // Plain labels instead of the widget name (which contains "parts." and gap numbers).
            if (isInsert) el.placeholder = `Insert ${numbers.get(name)}`;
            else el.placeholder = "Part";
        }
    }
    if (changed) {
        const size = node.computeSize?.();
        if (size) node.setSize([node.size[0], size[1]]);
        node.setDirtyCanvas?.(true, true);
    }
}

function refreshFields(node) {
    hookCombos(node);
    colorInserts(node);
    sizeFields(node);
}

// Links into dynamic inputs (inserts inside a gap) are dropped when ComfyUI rebuilds the
// dropdown children on load. The origin of every link is saved in the node properties and
// reconnected once the inputs exist again. The list is used once per load.
const LINKS_PROP = "slarti_links";

function linkSources(node) {
    const graph = node.graph;
    const sources = [];
    if (!graph?.links) return sources;
    for (const input of node.inputs ?? []) {
        if (input?.link == null) continue;
        const link = typeof graph.links.get === "function" ? graph.links.get(input.link) : graph.links[input.link];
        if (!link) continue;
        sources.push({
            name: input.name,
            origin_id: link.origin_id ?? link.originId,
            origin_slot: link.origin_slot ?? link.originSlot,
        });
    }
    return sources;
}

// True when the input is really connected to this node (a stale link id is not enough).
function linkedHere(node, idx) {
    const id = node.inputs?.[idx]?.link;
    if (id == null) return false;
    const graph = node.graph;
    const link = typeof graph?.links?.get === "function" ? graph.links.get(id) : graph?.links?.[id];
    if (!link) return false;
    return (link.target_id ?? link.targetId) == node.id && (link.target_slot ?? link.targetSlot) == idx;
}

// True when the entry is done. False when the input does not exist yet or the origin is missing.
function tryRestoreLink(node, entry) {
    const idx = (node.inputs ?? []).findIndex((i) => i?.name === entry.name);
    if (idx < 0) return false;
    if (linkedHere(node, idx)) return true;
    const origin = node.graph?.getNodeById?.(entry.origin_id);
    if (!origin?.outputs?.[entry.origin_slot]) return false;
    origin.connect(entry.origin_slot, node, idx);
    return linkedHere(node, idx);
}

// The dynamic inputs appear a few ticks after load, so retry for a short while.
function restoreLinks(node, attempt = 0) {
    const saved = node.properties?.[LINKS_PROP] ?? [];
    if (!saved.length) return;
    const pending = saved.filter((entry) => !tryRestoreLink(node, entry));
    node.properties[LINKS_PROP] = pending;
    if (pending.length && attempt < 6) {
        setTimeout(() => restoreLinks(node, attempt + 1), 200 * (attempt + 1));
    }
}

// ComfyUI hides the text field of a linked input and shows only the input dot.
// Draw a labelled bar in the same row, so every linked insert is visible and separate.
function drawLinkedInserts(node, ctx) {
    const linked = linkedNames(node);
    const numbers = insertNumbers(node);
    for (const w of node.widgets ?? []) {
        if (!INSERT_FIELD.test(w?.name ?? "") || !linked.has(w.name) || w.y == null) continue;
        const x = 12;
        const y = w.y + 10;
        const width = node.size[0] - 24;
        ctx.save();
        ctx.fillStyle = "rgba(70, 130, 180, 0.30)";
        ctx.beginPath();
        ctx.roundRect(x, y, width, LINKED_INSERT_HEIGHT, 4);
        ctx.fill();
        ctx.fillStyle = "#c8d4de";
        ctx.font = "11px sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(`Insert ${numbers.get(w.name)} (linked)`, x + 8, y + LINKED_INSERT_HEIGHT / 2);
        ctx.restore();
    }
}

// ---------------------------------------------------------------------------
// 1) Keep insert texts when the number of inserts changes.
//    ComfyUI's dynamic combo rebuilds its child widgets on every value change,
//    which would wipe what you typed. We remember the child values per node and
//    put them back after the rebuild.
// ---------------------------------------------------------------------------

const isChildWidget = (w) => typeof w?.name === "string" && w.name.includes(".");

function memory(node) {
    if (!node.__slartiMemory) node.__slartiMemory = {};
    return node.__slartiMemory;
}

function remember(node) {
    const mem = memory(node);
    for (const w of node.widgets ?? []) {
        if (isChildWidget(w)) mem[w.name] = w.value;
    }
}

function recall(node, known) {
    const mem = memory(node);
    for (const w of node.widgets ?? []) {
        if (!isChildWidget(w) || known.has(w) || w.__slartiRecalled) continue;
        w.__slartiRecalled = true;
        if (w.name in mem && mem[w.name] !== undefined && w.value !== mem[w.name]) {
            w.value = mem[w.name];
        }
    }
}

function findValueDescriptor(obj) {
    let p = obj;
    while (p) {
        const d = Object.getOwnPropertyDescriptor(p, "value");
        if (d) return d;
        p = Object.getPrototypeOf(p);
    }
    return null;
}

function hookCombos(node) {
    for (const w of node.widgets ?? []) {
        if (DYNAMIC_COMBO.test(w?.name ?? "")) hookInsertCombo(node, w);
    }
}

function hookInsertCombo(node, combo) {
    if (!combo || combo.__slartiHooked) return;
    const desc = findValueDescriptor(combo);
    if (!desc || typeof desc.set !== "function") return;
    combo.__slartiHooked = true;
    Object.defineProperty(combo, "value", {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        get() {
            return desc.get ? desc.get.call(this) : undefined;
        },
        set(v) {
            if (app.configuringGraph) {
                desc.set.call(this, v);
                setTimeout(() => refreshFields(node), 0);
                return;
            }
            remember(node);
            const known = new Set(node.widgets ?? []);
            desc.set.call(this, v);
            recall(node, known);
            refreshFields(node);
            setTimeout(() => {
                recall(node, known);
                refreshFields(node);
                node.setDirtyCanvas?.(true, true);
            }, 0);
        },
    });
}

// ---------------------------------------------------------------------------
// 2) Wildcards off  =>  seed and "control after generate" are hidden and the
//    control is forced to "fixed", so no new seed can ever be generated.
//    Switching back on restores the previous control mode.
// ---------------------------------------------------------------------------

function seedControl(node) {
    const seed = findWidget(node, "seed");
    const linked = seed?.linkedWidgets?.find((w) => w.name === "control_after_generate");
    return linked ?? findWidget(node, "control_after_generate");
}

function applyWildcardState(node) {
    const toggle = findWidget(node, "wildcards");
    const seed = findWidget(node, "seed");
    const control = seedControl(node);
    if (!toggle || !seed) return;

    node.properties ??= {};
    const on = toggle.value !== false;

    if (control) {
        if (on) {
            const prev = node.properties[CONTROL_PROP];
            if (prev && control.value === "fixed") control.value = prev;
        } else if (control.value !== "fixed") {
            node.properties[CONTROL_PROP] = control.value;
            control.value = "fixed";
        }
    }

    const hidden = !on;
    let changed = seed.hidden !== hidden || (control && control.hidden !== hidden);
    seed.hidden = hidden;
    if (control) control.hidden = hidden;

    if (changed) {
        const minH = node.computeSize?.()[1];
        if (minH) node.setSize([node.size[0], minH]);
        node.setDirtyCanvas?.(true, true);
    }
}

function hookWildcardToggle(node) {
    const toggle = findWidget(node, "wildcards");
    if (!toggle || toggle.__slartiHooked) return;
    toggle.__slartiHooked = true;
    const orig = toggle.callback;
    toggle.callback = function (...args) {
        const r = orig?.apply(this, args);
        applyWildcardState(node);
        return r;
    };
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 3) slarti-lora-text: the Bypass switch recolours the node like ComfyUI's
//    standard bypass colour. The text, model and CLIP pass through in Python.
// ---------------------------------------------------------------------------

const LORA_NODE_TYPE = "SlartiLoraText";
const BYPASS_BGCOLOR = "#FF00FF"; // ComfyUI's NODE_BYPASS_BGCOLOR

function applyLoraBypass(node) {
    const sw = findWidget(node, "active");
    if (!sw) return;
    if (sw.value === false) {
        if (!node.__slartiSavedBg) node.__slartiSavedBg = { bgcolor: node.bgcolor };
        node.bgcolor = BYPASS_BGCOLOR;
    } else if (node.__slartiSavedBg) {
        node.bgcolor = node.__slartiSavedBg.bgcolor;
        node.__slartiSavedBg = null;
    }
    node.setDirtyCanvas?.(true, true);
}

function hookBypassSwitch(node) {
    const sw = findWidget(node, "active");
    if (!sw || sw.__slartiHooked) return;
    sw.__slartiHooked = true;
    const orig = sw.callback;
    sw.callback = function (...args) {
        const r = orig?.apply(this, args);
        applyLoraBypass(node);
        return r;
    };
}

app.registerExtension({
    name: "slarti.lora_text",
    nodeCreated(node) {
        if (node?.comfyClass !== LORA_NODE_TYPE) return;

        hookBypassSwitch(node);

        const onConfigure = node.onConfigure;
        node.onConfigure = function (...args) {
            const r = onConfigure?.apply(this, args);
            setTimeout(() => applyLoraBypass(node), 0);
            return r;
        };

        setTimeout(() => {
            const text = findWidget(node, "text_add");
            const el = text?.element ?? text?.inputEl;
            if (el) el.placeholder = "Add text";
            applyLoraBypass(node);
        }, 0);
    },
});

app.registerExtension({
    name: "slarti.multiple_prompt",
    nodeCreated(node) {
        if (node?.comfyClass !== NODE_TYPE) return;

        hookCombos(node);
        hookWildcardToggle(node);

        if (!app.configuringGraph) {
            for (const [name, value] of Object.entries(NEW_NODE_DEFAULTS)) {
                const w = findWidget(node, name);
                if (w && w.value !== value) w.value = value;
            }
        }

        const onConfigure = node.onConfigure;
        node.onConfigure = function (...args) {
            const r = onConfigure?.apply(this, args);
            setTimeout(() => {
                restoreLinks(node);
                applyWildcardState(node);
                refreshFields(node);
            }, 0);
            return r;
        };

        // Runs after the whole graph is loaded, which is the last point where the links are still known.
        const onAfterGraphConfigured = node.onAfterGraphConfigured;
        node.onAfterGraphConfigured = function (...args) {
            const r = onAfterGraphConfigured?.apply(this, args);
            restoreLinks(this);
            return r;
        };

        const onSerialize = node.onSerialize;
        node.onSerialize = function (o) {
            const r = onSerialize?.call(this, o);
            o.properties = { ...(o.properties ?? {}), [LINKS_PROP]: linkSources(this) };
            return r;
        };

        setTimeout(() => {
            applyWildcardState(node);
            refreshFields(node);
        }, 0);

        const onDrawForeground = node.onDrawForeground;
        node.onDrawForeground = function (ctx, ...rest) {
            const r = onDrawForeground?.call(this, ctx, ...rest);
            drawLinkedInserts(this, ctx);
            return r;
        };

        const onConnectionsChange = node.onConnectionsChange;
        node.onConnectionsChange = function (...args) {
            const r = onConnectionsChange?.apply(this, args);
            setTimeout(() => refreshFields(node), 0);
            return r;
        };
    },
});
