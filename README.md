# slarti-prompt

A small ComfyUI node pack for building prompts and adding LoRAs. It has three nodes:

| Node | What it does | Output |
|---|---|---|
| **slarti-multiple-prompt** | Builds a prompt from parts and inserts, with wildcards. | `positive` |
| **slarti-prompt** | One plain text field. | `text_out` |
| **slarti-lora-text** | Applies a LoRA to MODEL and CLIP and passes text through. Has a Bypass switch. | `MODEL`, `CLIP`, `text_out` |

![The three nodes together](docs/screenshots/overview.jpg)

Built-in wildcards: `{option1|option2|option3}` choices and `__name__` wildcard files. No other custom node packs needed.

---

## slarti-multiple-prompt

Write your prompt in **parts**. There is an **insert** above the first part and one below the last. Choose how many parts you need (1–10). Each part except the last can get **extra inserts** below it: the `gap` dropdown under a part adds up to 20 more insert fields between that part and the next one, and it is 0 by default. The node joins everything into one `positive` output. Swap small details such as glasses, hair color or clothing in the inserts without touching the rest of the prompt.

| Widget | Type | Description |
|---|---|---|
| `parts` | dropdown `1`–`10` (default `1`) | Number of parts. It shows `insert_top`, `part_1` … `part_n` and `insert_bottom`. |
| `gap` (under each part except the last) | dropdown `0`–`20` (default `0`) | Extra insert fields between that part and the next one. |
| `wildcards` | toggle `on` / `off` (default `off`) | Resolve wildcards. When `off`, the text is passed through unchanged and the seed is hidden and frozen. |
| `seed` | INT (only visible when `wildcards` is `on`) | Seed for the wildcard choices. Use *fixed* to keep a result, *randomize* for a new variant on every run. |

Insert fields have a light blue background, so you can tell them apart from the part fields at a glance. The part fields are taller than the insert fields.

Every text field can take an optional link: drag a `STRING` connection onto the field and the field uses the linked text instead of what you typed. A linked insert becomes a thin bar labelled `Insert N (linked)`, so each input dot keeps its own row and the inserts stay apart. The inserts are numbered `Insert 1`, `Insert 2`, … from top to bottom. The `text_out` of **slarti-prompt** or **slarti-lora-text** can be linked this way.

### How the parts are joined

Fields are joined in this order, separated by **a blank line**:

```
insert_top
part_1
gap 1 inserts (only if the gap is above 0)
part_2
gap 2 inserts
…
part_n
insert_bottom
```

Empty fields are skipped, so you never get stray blank lines.

With 3 parts and 1 extra insert between part 1 and part 2:

```
insert_top:        photorealistic
part_1:            Portrait of a woman in a cafe
gap 1, insert 1:   wearing glasses
part_2:            soft window light, 85mm
part_3:            warm tones
insert_bottom:     film grain
```

Output:

```
photorealistic

Portrait of a woman in a cafe

wearing glasses

soft window light, 85mm

warm tones

film grain
```

Changing the number of parts keeps the text you already typed. If you go from 3 parts down to 1 and back up to 3, parts 2 and 3 come back with their text while the workflow is open.

---

## Wildcards

Wildcards work in **every** field of **slarti-multiple-prompt** (all parts and all inserts) and can be used as often as you like.

### Choices: `{a|b|c}`

One of the options is picked at random.

```
{brown hair|blonde hair|red hair}
```

→ `brown hair`, `blonde hair` or `red hair`

### Nested choices

Choices can be nested to any depth.

```
{red|{dark|light} blue} dress
```

→ `red dress`, `dark blue dress` or `light blue dress`

### Empty option: "sometimes nothing"

Leave an option empty to sometimes output nothing.

```
woman, {wearing glasses|}, soft light
```

→ `woman, wearing glasses, soft light` or `woman, soft light`

When an empty option is picked, the comma next to it is removed as well, so you never get leftovers like `woman, , soft light` or a trailing `dress,`. Double spaces are cleaned up too.

Tip: repeat an option to make it more likely. `{glasses|glasses|}` gives glasses about two times out of three.

### Wildcard files: `__name__`

`__name__` picks a random line from the text file `name.txt` in the wildcard folder:

```
ComfyUI/user/slarti-prompt/wildcards/
```

The folder lives in ComfyUI's **user** folder, so your wildcard files survive node updates and reinstalls. It is created on first start, together with an example file `haircolor.txt`.

Example `haircolor.txt`:

```
# lines starting with # are comments, empty lines are ignored
brown hair
blonde hair
red hair
{short|long} silver hair
```

Use it in a prompt:

```
Portrait of a woman, __haircolor__, soft light
```

- **Subfolders:** `__clothes/dresses__` reads `wildcards/clothes/dresses.txt`.
- Lines in a wildcard file can contain `{a|b}` choices and other `__name__` wildcards.
- Files are read as UTF-8.
- A wildcard whose file is missing stays in the text unchanged, and a warning is written to the ComfyUI console.
- After you edit a wildcard file, the node runs again automatically on the next queue.

### Seed

All choices depend on the `seed`:

- **Same seed + same text = same result.** Set `control after generate` to *fixed* to keep a prompt you like.
- Set it to *randomize* to get a new combination on every run.
- Each field has its own random sequence. Editing `insert_bottom` does not change the choices in `part_1`.

### Braces without `|` stay as they are

`{` … `}` without a `|` inside is treated as normal text. JSON or other text that uses braces passes through safely:

```
{"style": "photo", "hair": "{brown|blonde}"}
```

→ `{"style": "photo", "hair": "blonde"}`

### Escaping

To output `{`, `}` or `|` literally inside a choice, write `\{`, `\}` or `\|`.

### Turning wildcards off

`wildcards` is **off** by default. Set it to **on** to resolve choices and wildcard files. When it is off, every field passes through unchanged, braces and `__name__` included.

When `wildcards` is `off`:

- the `seed` widget and its *control after generate* are hidden,
- *control after generate* is set to *fixed*, so **no new seed is ever generated**,
- the node does not re-run on its own, and nothing downstream re-runs because of it.

When you switch `wildcards` back `on`, the seed reappears with its previous *control after generate* mode (for example *randomize*).

---

## slarti-prompt

A plain text field. Type your text in it, or link a `STRING` into it. The text goes out as `text_out`.

| Widget / input | Type | Description |
|---|---|---|
| `text` | multiline text (can be linked) | The text. |

| Output | Type | Description |
|---|---|---|
| `text_out` | STRING | The text. |

Use it for pieces of text you reuse: connect its `text_out` to any text field of **slarti-multiple-prompt** or to the `text_in` of **slarti-lora-text**.

---

## slarti-lora-text

Applies a LoRA to MODEL and CLIP and passes the text through.

| Input / widget | Type | Description |
|---|---|---|
| `Bypass` (top row) | toggle `no` / `yes` | `no` = the LoRA is applied and the text is extended. `yes` = **Bypass**: MODEL, CLIP and text pass through unchanged, and the node is coloured like ComfyUI's standard bypass. |
| `model`, `clip` | MODEL, CLIP (optional) | Model and CLIP to patch. |
| `text_in` | STRING (optional input) | Text input from another node. |
| `text_add` | multiline text | Text added to `text_in`, separated by a space. Independent of any LoRA trigger words. |
| `lora_name` | dropdown | LoRA file from the `loras` folder. |
| `strength_model`, `strength_clip` | FLOAT | LoRA strength for MODEL and CLIP. |

| Output | Type | Description |
|---|---|---|
| `MODEL`, `CLIP` | MODEL, CLIP | The patched model and CLIP. |
| `text_out` | STRING | `text_in` with `text_add` appended. |

The LoRA file is loaded on each run.

![Bypass on](docs/screenshots/lora-bypass.jpg)

---

## Installation

### ComfyUI Manager / Registry

Search for **slarti-prompt** in the ComfyUI Manager.

### Manual

```
cd ComfyUI/custom_nodes
git clone https://github.com/Slartibart23/slarti-prompt
```

Restart ComfyUI. The nodes are under **slarti**, or search for `slarti`.

No extra Python dependencies.

### Requirements

A recent ComfyUI with V3 node API support for dynamic inputs (`DynamicCombo`). Tested with ComfyUI 0.41.2 and frontend 1.55.17.

---

## License

MIT
