import asyncio
import json
import os
import sys

import ollama
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

MODEL = os.environ.get("CHAT_MODEL", "qwen2.5:1.5b")
SERVER = [sys.executable, "mcp_server/parking_mcp.py"]
SYSTEM = (
    "You answer questions about a parking lot using the tools. "
    "Use a tool for every question about current or past state. "
    "Only state numbers the tools return. Keep answers short."
)


def to_ollama_tools(mcp_tools) -> list[dict]:
    return [
        {
            "type": "function",
            "function": {
                "name": t.name,
                "description": t.description or "",
                "parameters": t.inputSchema,
            },
        }
        for t in mcp_tools.tools
    ]


async def ask(session: ClientSession, tools: list[dict], question: str) -> str:
    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": question},
    ]
    while True:
        resp = ollama.chat(model=MODEL, messages=messages, tools=tools)
        msg = resp["message"]
        messages.append(msg)
        calls = msg.get("tool_calls") or []
        if not calls:
            return msg["content"]
        for c in calls:
            name = c["function"]["name"]
            args = dict(c["function"].get("arguments") or {})
            result = await session.call_tool(name, args)
            text = "".join(
                block.text for block in result.content if hasattr(block, "text")
            )
            messages.append({"role": "tool", "content": text})


async def main() -> None:
    params = StdioServerParameters(command=SERVER[0], args=SERVER[1:], env=os.environ.copy())
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            tools = to_ollama_tools(await session.list_tools())
            print(f"Connected to parking MCP ({len(tools)} tools) with {MODEL}.")
            print("Type a question, or 'exit'.")
            while True:
                q = input("\nYou: ").strip()
                if q.lower() in ("exit", "quit"):
                    break
                if q:
                    print("Assistant:", await ask(session, tools, q))


if __name__ == "__main__":
    asyncio.run(main())