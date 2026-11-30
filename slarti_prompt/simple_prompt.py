from __future__ import annotations

from comfy_api.latest import io


class SlartiPrompt(io.ComfyNode):
    """A plain text field. Its text goes out as STRING, and it can be linked from another node."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="SlartiPrompt",
            display_name="slarti-prompt",
            category="slarti",
            description="A simple text field. The text goes out as text_out.",
            search_aliases=["prompt", "text", "insert", "slarti"],
            inputs=[
                io.String.Input(
                    "text", multiline=True, default="", dynamic_prompts=False,
                    tooltip="The text. Type it here, or link it from another node.",
                ),
            ],
            outputs=[io.String.Output("text_out", display_name="text_out")],
        )

    @classmethod
    def execute(cls, text: str) -> io.NodeOutput:
        return io.NodeOutput("" if text is None else str(text))
