#!/bin/bash
cd "$(dirname "$0")"
echo "=== Wompybot Status & Logs ==="
pm2 status
echo ""
echo "=== Recent Logs ==="
pm2 logs wompybot --lines 20 --nostream
echo ""
read -p "Press Enter to close..."
