from comfy_api.latest import ComfyExtension, io

from .slarti_prompt.lora_text import SlartiLoraText
from .slarti_prompt.node import SlartiMultiplePrompt, ensure_wildcard_dir
from .slarti_prompt.simple_prompt import SlartiPrompt

WEB_DIRECTORY = "./web/js"


class SlartiPromptExtension(ComfyExtension):
    async def on_load(self) -> None:
        ensure_wildcard_dir()

    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return [SlartiMultiplePrompt, SlartiPrompt, SlartiLoraText]


async def comfy_entrypoint() -> SlartiPromptExtension:
    return SlartiPromptExtension()
