#!/bin/sh
# The outside clock for the home Sprite. A Sprite sleeps when nobody calls it, and its timers sleep too.
# Run this once an hour from any always-on machine (cron: 7 * * * * /path/to/clock.sh).
# It wakes home, which starts any due re-checks and reads new mail, then keeps calling once a minute
# while home says it is busy (at most 3 hours), so the Sprite is awake only while there is work.
URL="${TWINS_HOME_URL:-https://twins-home-b65di.sprites.app}/api/tick"
i=0
while [ $i -lt 180 ]; do
  out=$(curl -s -m 30 "$URL") || out=''
  case "$out" in *'"busy":true'*) ;; *) [ $i -gt 0 ] && exit 0 ;; esac
  i=$((i + 1))
  sleep 60
done
