# Start of the counting window: the later of "24 hours ago" and the last reset.
NOW=${NOW:-$(date +%s)}
SINCE=$(( NOW - 86400 ))
if [ -r /etc/check-reset ]; then
  R=$(cat /etc/check-reset)
  [ "$R" -gt "$SINCE" ] 2>/dev/null && SINCE=$R
fi
SINCE_DATE=$(date -d @"$SINCE" '+%Y-%m-%d %H:%M:%S')

