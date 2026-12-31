#!/bin/sh
# Ask the running server for its tools, and use one that reads Mealie with the token it made.
# `task listing:image` runs this beside the item's own parts, which it reaches by their names.
set -eu
ask() {
  curl -fsS http://mealie-mcp:8765/mcp -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' -d "$1"
}
ask '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -q '"name":"get_recipes"'
answer=$(ask '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_recipes","arguments":{}}}')
echo "$answer" | grep -q '"isError":false' || { echo "$answer" >&2; exit 1; }
echo "the server lists its tools, and reads Mealie's recipes with its token"
