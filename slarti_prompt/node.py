from __future__ import annotations

import logging
import os

import folder_paths
from comfy_api.latest import io

from .wildcards import resolve_text

log = logging.getLogger("slarti-prompt")

MAX_PARTS = 10
MAX_GAP_INSERTS = 20
SEPARATOR = "\n\n"
DEFAULT_PARTS = "1"

EXAMPLE_FILE = "haircolor.txt"
EXAMPLE_CONTENT = """# slarti-prompt example wildcard file.
# Use it in a prompt as __haircolor__ - one random line is picked.
# Empty lines and lines starting with # are ignored.
brown hair
blonde hair
red hair
black hair
{short|long} silver hair
"""


def wildcard_dir() -> str:
    return os.path.join(folder_paths.get_user_directory(), "slarti-prompt", "wildcards")


def ensure_wildcard_dir() -> None:
    path = wildcard_dir()
    if os.path.isdir(path):
        return
    try:
        os.makedirs(path, exist_ok=True)
        with open(os.path.join(path, EXAMPLE_FILE), "w", encoding="utf-8") as f:
            f.write(EXAMPLE_CONTENT)
        log.info("[slarti-prompt] created wildcard folder %s", path)
    except OSError as e:
        log.warning("[slarti-prompt] could not create wildcard folder %s: %s", path, e)


def _wildcard_dir_signature() -> tuple:
    """Changes whenever a wildcard file is added, removed or edited."""
    path = wildcard_dir()
    sig = []
    for root, _dirs, files in os.walk(path):
        for name in files:
            if name.lower().endswith(".txt"):
                full = os.path.join(root, name)
                try:
                    st = os.stat(full)
                    sig.append((full, st.st_mtime_ns, st.st_size))
                except OSError:
                    pass
    return tuple(sorted(sig))


def _text_input(name: str, tooltip: str, display_name: str | None = None) -> io.String.Input:
    return io.String.Input(
        name, display_name=display_name, multiline=True, default="", dynamic_prompts=False, tooltip=tooltip,
    )


def _gap_fields(gap: int, count: int) -> list[io.Input]:
    return [
        _text_input(f"g{gap}_{k}", f"Extra insert {k} between part {gap} and part {gap + 1}.", "Insert")
        for k in range(1, count + 1)
    ]


def _gap_input(gap: int) -> io.DynamicCombo.Input:
    """How many extra inserts sit between part `gap` and part `gap + 1`. Default 0."""
    return io.DynamicCombo.Input(
        f"gap_{gap}",
        options=[io.DynamicCombo.Option(str(n), _gap_fields(gap, n)) for n in range(0, MAX_GAP_INSERTS + 1)],
        tooltip=f"Extra inserts between part {gap} and part {gap + 1}. Default 0.",
        extra_dict={"default": "0"},
    )


def _parts_fields(count: int) -> list[io.Input]:
    """insert_top, part_1, [extra inserts], part_2, ..., part_n, insert_bottom."""
    fields: list[io.Input] = [_text_input("insert_top", "Insert text, placed before part 1.", "Insert")]
    for i in range(1, count + 1):
        fields.append(_text_input(f"part_{i}", f"Part {i} of the prompt.", "Part"))
        if i < count:
            fields.append(_gap_input(i))
    fields.append(_text_input("insert_bottom", "Insert text, placed after the last part.", "Insert"))
    return fields


def _parts_input() -> io.DynamicCombo.Input:
    return io.DynamicCombo.Input(
        "parts",
        options=[io.DynamicCombo.Option(str(n), _parts_fields(n)) for n in range(1, MAX_PARTS + 1)],
        tooltip="Number of parts. Each part except the last can get extra inserts below it.",
        extra_dict={"default": DEFAULT_PARTS},
    )


def _wildcards_enabled(wildcards) -> bool:
    return wildcards in (True, "on", "true", "True")


def _flatten(values: dict) -> dict:
    """Nested DynamicCombo values may arrive as dicts; merge them into one flat mapping."""
    flat: dict = {}
    for key, value in values.items():
        if isinstance(value, dict):
            flat.update(_flatten(value))
        else:
            flat[key] = value
    return flat


def _as_int(value, low: int, high: int, default: int) -> int:
    try:
        return max(low, min(int(value), high))
    except (TypeError, ValueError):
        return default


def _ordered_fields(parts: dict | None) -> list[tuple[str, str]]:
    """Returns (name, text) in prompt order: insert_top, part_1, [extra inserts], part_2, ..., insert_bottom."""
    flat = _flatten(parts or {})
    count = _as_int(flat.get("parts", DEFAULT_PARTS), 1, MAX_PARTS, int(DEFAULT_PARTS))
    names: list[str] = ["insert_top"]
    for i in range(1, count + 1):
        names.append(f"part_{i}")
        if i < count:
            extra = _as_int(flat.get(f"gap_{i}", "0"), 0, MAX_GAP_INSERTS, 0)
            names += [f"g{i}_{k}" for k in range(1, extra + 1)]
    names.append("insert_bottom")
    return [(name, flat.get(name, "")) for name in names]


class SlartiMultiplePrompt(io.ComfyNode):
    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="SlartiMultiplePrompt",
            display_name="slarti-multiple-prompt",
            category="slarti",
            description=(
                "Builds a prompt from parts with an insert above the first and below the last. Each part can get "
                "extra inserts below it. Parts are joined with a blank line, empty fields are skipped. "
                "Supports {a|b|c} choices and __name__ wildcard files."
            ),
            search_aliases=["prompt", "positive", "wildcard", "insert", "slarti"],
            inputs=[
                _parts_input(),
                io.Boolean.Input(
                    "wildcards", default=False, label_on="on", label_off="off",
                    tooltip="Resolve {a|b|c} choices and __name__ wildcard files. "
                            "When off, text passes through unchanged, the seed is hidden and frozen.",
                ),
                io.Int.Input(
                    "seed", default=0, min=0, max=0xFFFFFFFFFFFFFFFF, control_after_generate=True,
                    tooltip="Seed for wildcard choices. Same seed and text give the same result. "
                            "Only used when wildcards is on.",
                ),
            ],
            outputs=[io.String.Output("positive", display_name="positive")],
        )

    @classmethod
    def fingerprint_inputs(cls, wildcards=None, **kwargs):
        # Re-run when wildcard files change on disk.
        return _wildcard_dir_signature() if _wildcards_enabled(wildcards) else ""

    @classmethod
    def execute(cls, wildcards: bool = False, seed: int = 0, parts: dict | None = None) -> io.NodeOutput:
        fields = _ordered_fields(parts)

        enabled = _wildcards_enabled(wildcards)
        seed = int(seed or 0) if enabled else 0
        wc_dir = wildcard_dir()
        parts = []
        missing: set[str] = set()
        for name, text in fields:
            text = "" if text is None else str(text)
            if enabled and text:
                text, miss = resolve_text(text, seed, name, wc_dir)
                missing |= miss
            text = text.strip()
            if text:
                parts.append(text)

        if missing:
            log.warning(
                "[slarti-prompt] wildcard file(s) not found in %s: %s",
                wc_dir, ", ".join(sorted(missing)),
            )
        return io.NodeOutput(SEPARATOR.join(parts))
