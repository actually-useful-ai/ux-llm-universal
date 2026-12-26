#!/bin/bash
cd -- "$(dirname "$0")" || exit 1
export $(cat .env | grep -v '^#' | xargs)
exec node dist/index.js
