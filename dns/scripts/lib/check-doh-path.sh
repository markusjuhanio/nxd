#!/bin/bash
# Prints the current DoH path (without leading slash) from dnsdist users file.
grep -oP 'path="/\Kdns-[0-9a-f]+' /opt/nxd/dns/data/users.lua | head -n1
