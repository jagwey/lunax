#!/bin/bash
# Double-click in Finder to stop REI.
cd "$(dirname "$0")" || exit 1
bash "bin/rei-stop.sh"
echo ""
echo "You can close this window."
