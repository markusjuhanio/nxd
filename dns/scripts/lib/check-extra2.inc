LOGUSE=$(df --output=pcent /var/log | tail -n1 | tr -dc 0-9)
[ "$LOGUSE" -gt 80 ] && WARN+=(log-space)
