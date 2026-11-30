from __future__ import annotations

import folder_paths
import comfy.sd
import comfy.utils
from comfy_api.latest import io

TEXT_SEPARATOR = " "


class SlartiLoraText(io.ComfyNode):
    """LoRA plus text in one node.

    Model and CLIP go through a LoRA with its own strengths. The text field goes out
    as STRING; it can be typed or linked from another node. With the switch off
    (Bypass) everything passes through unchanged.
    """

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="SlartiLoraText",
            display_name="slarti-lora-text",
            category="slarti",
            description=(
                "Applies a LoRA to MODEL and CLIP and passes the text through. "
                "With the switch off the node is bypassed: MODEL, CLIP and text pass through unchanged."
            ),
            search_aliases=["lora", "text", "bypass", "slarti"],
            inputs=[
                io.Boolean.Input(
                    "active", default=True, display_name="Bypass", label_on="no", label_off="yes",
                    tooltip="Bypass yes: MODEL, CLIP and text pass through unchanged and the node is coloured "
                            "like ComfyUI's bypass. Bypass no: the LoRA is applied.",
                ),
                io.Model.Input("model", optional=True, tooltip="MODEL input."),
                io.Clip.Input("clip", optional=True, tooltip="CLIP input."),
                io.String.Input(
                    "text_in", optional=True, force_input=True,
                    tooltip="Text input. Incoming text from another node.",
                ),
                io.String.Input(
                    "text_add", multiline=True, default="", dynamic_prompts=False,
                    tooltip="Text added to the text input, separated by ', '. Independent of any LoRA trigger words.",
                ),
                io.Combo.Input(
                    "lora_name", options=folder_paths.get_filename_list("loras"),
                    tooltip="LoRA file from the loras folder.",
                ),
                io.Float.Input(
                    "strength_model", default=1.0, min=-100.0, max=100.0, step=0.01,
                    tooltip="LoRA strength for the MODEL.",
                ),
                io.Float.Input(
                    "strength_clip", default=1.0, min=-100.0, max=100.0, step=0.01,
                    tooltip="LoRA strength for the CLIP.",
                ),
            ],
            outputs=[
                io.Model.Output("MODEL", display_name="MODEL"),
                io.Clip.Output("CLIP", display_name="CLIP"),
                io.String.Output("text_out", display_name="text_out"),
            ],
        )

    @classmethod
    def execute(cls, text_add: str, lora_name: str, strength_model: float, strength_clip: float,
                active: bool = True, model=None, clip=None, text_in: str | None = None) -> io.NodeOutput:
        text_in = "" if text_in is None else str(text_in)
        if not active:
            return io.NodeOutput(model, clip, text_in)

        text_add = (text_add or "").strip()
        if text_add:
            text = f"{text_in.rstrip()}{TEXT_SEPARATOR}{text_add}" if text_in.strip() else text_add
        else:
            text = text_in

        if model is not None and lora_name:
            path = folder_paths.get_full_path_or_raise("loras", lora_name)
            lora = comfy.utils.load_torch_file(path, safe_load=True)
            model, clip = comfy.sd.load_lora_for_models(model, clip, lora, strength_model, strength_clip)

        return io.NodeOutput(model, clip, text)
