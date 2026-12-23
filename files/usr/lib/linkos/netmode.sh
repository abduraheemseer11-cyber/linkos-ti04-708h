#!/bin/sh
# netmode.sh bridge|router
# bridge: WAN port joins br-lan, DHCP server off. router: stock OpenWrt layout.

dev=$(uci -q show network | sed -n "s/^network\.\([^.]*\)\.name='br-lan'$/\1/p" | head -n1)
[ -n "$dev" ] || exit 1
uci -q del_list network.$dev.ports='wan'

case "$1" in
bridge)
	uci add_list network.$dev.ports='wan'
	uci -q delete network.wan
	uci -q delete network.wan6
	uci set dhcp.lan.ignore='1'
	;;
router)
	uci set network.wan=interface
	uci set network.wan.device='wan'
	uci set network.wan.proto='dhcp'
	uci set network.wan6=interface
	uci set network.wan6.device='wan'
	uci set network.wan6.proto='dhcpv6'
	uci -q delete network.lan.gateway
	uci -q delete network.lan.dns
	uci -q delete dhcp.lan.ignore
	;;
*)
	exit 1
	;;
esac

uci commit network
uci commit dhcp
