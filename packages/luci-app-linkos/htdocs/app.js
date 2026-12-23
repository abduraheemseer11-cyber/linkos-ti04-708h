'use strict';
const AR = {Username:'اسم المستخدم',Password:'كلمة المرور',Country:'الدولة',Language:'اللغة',Login:'دخول',Logout:'خروج',
	terms:'أوافق على استخدام الجهاز وفق أنظمة الترددات في بلدي',Main:'الرئيسية',Wireless:'اللاسلكي',Network:'الشبكة',
	Advanced:'متقدم',Services:'الخدمات',System:'النظام',Save:'حفظ',Apply:'تطبيق التغييرات',Discard:'إلغاء التغييرات',Reboot:'إعادة التشغيل'};
const COUNTRIES = ['YE','SA','AE','OM','EG','JO','IQ','QA','KW','BH','KR','US','GB','DE','BO'];
const $ = (s) => document.querySelector(s);
const t = (k) => (localStorage_get('lang') === 'ar' && AR[k]) || k;
let sid = null, rpcId = 0, timer = null, tab = 'Main', collectors = [], history = [], prev = {}, render = 0;

function localStorage_get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function localStorage_set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

/* Build DOM with text nodes only: SSIDs and neighbour names are untrusted. */
function h(tag, attrs, ...kids) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs || {})) {
		if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
		else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
	}
	el.append(...kids.flat().filter((x) => x != null && x !== false));
	return el;
}

async function ubus(object, method, args = {}) {
	const res = await fetch('/ubus', {method: 'POST', body: JSON.stringify({jsonrpc: '2.0', id: ++rpcId, method: 'call',
		params: [sid || '00000000000000000000000000000000', object, method, args]})});
	const j = await res.json();
	if (j.error) {
		if (j.error.code === -32002 && sid) logout();
		throw new Error(j.error.message);
	}
	const [code, data] = j.result;
	if (code) { const e = new Error(`${object}.${method}: error ${code}`); e.code = code; throw e; }
	return data || {};
}
const quiet = (p, d = {}) => p.catch(() => d);
const uciGet = async (config) => (await quiet(ubus('uci', 'get', {config}), {values: {}})).values;
const sections = (cfg, type) => Object.values(cfg).filter((s) => s['.type'] === type);
const say = (m) => { $('#msg').textContent = m; };

/* ---------- form helpers ---------- */
function box(title, ...kids) { return h('section', null, h('h2', null, title), ...kids); }
function row(label, el) { return h('div', {class: 'row'}, h('span', null, label), el); }
function table(head, rows) {
	return h('div', {class: 'scroll'}, h('table', null, h('tr', null, head.map((x) => h('th', null, x))),
		rows.length ? rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))
			: h('tr', null, h('td', {colspan: head.length}, '—'))));
}

/* A field bound to one UCI option. Only changed values are staged. */
function field(label, config, section, option, data, choices, extra = {}) {
	const cur = String((data[section] || {})[option] ?? extra.def ?? '');
	let el;
	if (extra.check) {
		el = h('input', {type: 'checkbox', checked: cur === '1'});
	} else if (choices) {
		if (cur && !choices.some((c) => String(c[0]) === cur)) choices = [[cur, cur], ...choices];
		el = h('select', null, choices.map(([v, n]) => h('option', {value: v}, n)));
		el.value = cur;
	} else {
		el = h('input', {type: extra.type || 'text', value: cur});
	}
	const read = () => extra.check ? (el.checked ? '1' : '0') : el.value.trim();
	const initial = read();
	collectors.push(async () => {
		const v = read();
		if (v === initial) return;
		if (extra.valid && v !== '' && !extra.valid.test(v)) throw new Error(`${label}: invalid value`);
		if (v === '') await ubus('uci', 'delete', {config, section, options: [option]});
		else await ubus('uci', 'set', {config, section, values: {[option]: v}});
	});
	return row(label, el);
}
const IP = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;
const NUM = /^\d+$/;

/* ---------- tabs ---------- */
const TABS = {
	async Main(view) {
		const ports = h('div'), wifi = h('div'), sta = h('div'), near = h('div'), lldp = h('pre');
		const chart = h('canvas', {width: 600, height: 130}), rate = h('div', {class: 'hint'});
		const scan = async () => {
			near.replaceChildren('…');
			const [d, l] = await Promise.all([quiet(ubus('linkos', 'discover'), {devices: []}), quiet(ubus('linkos', 'lldp'))]);
			near.replaceChildren(table(['Name', 'Model', 'IP', 'MAC', 'SSID', 'Firmware'],
				(d.devices || []).map((x) => [x.name, x.model, x.ip, x.mac, x.essid, x.version])));
			lldp.textContent = l.output || '';
		};
		view.append(box('AP information', wifi), box('Throughput (br-lan)', chart, rate), box('Stations and signal', sta),
			box('Ethernet ports', ports),
			box('Discovery / Neighbors', h('button', {onclick: scan}, 'Scan'), near, h('h2', null, 'LLDP'), lldp));
		const update = async () => {
			const [p, devs, net] = await Promise.all([quiet(ubus('linkos', 'ports'), {ports: []}),
				quiet(ubus('iwinfo', 'devices'), {devices: []}), quiet(ubus('network.device', 'status', {name: 'br-lan'}))]);
			ports.replaceChildren(table(['Port', 'Link', 'Speed'],
				p.ports.map((x) => [x.name.toUpperCase(), x.up ? 'Up' : 'Down', x.up ? `${x.speed} Mbps` : '—'])));
			const info = [], clients = [];
			for (const device of devs.devices) {
				const i = await quiet(ubus('iwinfo', 'info', {device}));
				info.push([i.ssid, i.frequency ? `${i.frequency} MHz (ch ${i.channel})` : '—', i.htmode, i.bssid,
					i.encryption && i.encryption.enabled ? 'WPA' : 'Open', i.txpower != null ? `${i.txpower} dBm` : '—']);
				for (const c of (await quiet(ubus('iwinfo', 'assoclist', {device}), {results: []})).results) {
					const pct = Math.max(0, Math.min(100, (c.signal + 95) * 1.8));
					clients.push([c.mac, device, h('span', null, h('span', {class: 'sig'}, h('i', {style: `width:${pct}%`})), `${c.signal} dBm`),
						`${Math.round((c.rx.rate || 0) / 1000)} / ${Math.round((c.tx.rate || 0) / 1000)} Mbps`]);
				}
			}
			wifi.replaceChildren(table(['SSID', 'Frequency', 'Width', 'MAC', 'Security', 'TX power'], info));
			sta.replaceChildren(table(['Station', 'Interface', 'Signal', 'Rate RX / TX'], clients));
			if (net.statistics) {
				const now = {t: Date.now(), rx: net.statistics.rx_bytes, tx: net.statistics.tx_bytes};
				if (prev.t) {
					const mbps = (a) => Math.max(0, (now[a] - prev[a]) * 8 / 1000 / (now.t - prev.t));
					history = [...history, [mbps('rx'), mbps('tx')]].slice(-60);
					draw(chart, history);
					const last = history[history.length - 1];
					rate.textContent = `RX ${last[0].toFixed(2)} Mbps (teal) · TX ${last[1].toFixed(2)} Mbps (orange)`;
				}
				prev = now;
			}
		};
		scan();
		return update;
	},

	async Wireless(view) {
		const w = await uciGet('wireless');
		for (const radio of sections(w, 'wifi-device')) {
			const name = radio['.name'];
			const iface = sections(w, 'wifi-iface').find((s) => s.device === name);
			if (!iface) continue;
			const id = iface['.name'], five = radio.band === '5g';
			const mode = h('select', null, [['ap0', 'Access Point'], ['ap1', 'Access Point WDS'], ['sta0', 'Station'], ['sta1', 'Station WDS']]
				.map(([v, n]) => h('option', {value: v}, n)));
			mode.value = `${iface.mode || 'ap'}${iface.wds === '1' ? 1 : 0}`;
			const initial = mode.value;
			collectors.push(async () => {
				if (mode.value !== initial)
					await ubus('uci', 'set', {config: 'wireless', section: id,
						values: {mode: mode.value.slice(0, -1), wds: mode.value.slice(-1)}});
			});
			const channels = five ? ['auto', 36, 40, 44, 48, 149, 153, 157, 161] : ['auto', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
			const widths = five ? [['VHT20', '20 MHz'], ['VHT40', '40 MHz'], ['VHT80', '80 MHz']] : [['HT20', '20 MHz'], ['HT40', '40 MHz']];
			const power = h('input', {type: 'range', min: 1, max: 30, value: radio.txpower || 30});
			const powerTxt = h('span', null, radio.txpower ? `${radio.txpower} dBm` : 'Max');
			let moved = false;
			power.addEventListener('input', () => { moved = true; powerTxt.textContent = power.value === '30' ? 'Max' : `${power.value} dBm`; });
			collectors.push(async () => {
				if (!moved) return;
				if (power.value === '30') await quiet(ubus('uci', 'delete', {config: 'wireless', section: name, options: ['txpower']}));
				else await ubus('uci', 'set', {config: 'wireless', section: name, values: {txpower: power.value}});
			});
			view.append(box(five ? '5 GHz' : '2.4 GHz',
				field('Disabled', 'wireless', id, 'disabled', w, null, {check: true}),
				row('Wireless mode', mode),
				field('SSID', 'wireless', id, 'ssid', w, null, {valid: /^.{1,32}$/}),
				field('Hide SSID', 'wireless', id, 'hidden', w, null, {check: true}),
				field('Country code', 'wireless', name, 'country', w, COUNTRIES.map((c) => [c, c])),
				field('Channel width', 'wireless', name, 'htmode', w, widths),
				field('Channel', 'wireless', name, 'channel', w, channels.map((c) => [c, c])),
				row('Output power', h('span', null, power, ' ', powerTxt)),
				field('Security', 'wireless', id, 'encryption', w, [['none', 'None (open)'], ['psk2+ccmp', 'WPA2-AES']]),
				field('WPA2 key (8+ chars)', 'wireless', id, 'key', w, null, {type: 'password', valid: /^.{8,63}$/}),
				h('p', {class: 'hint'}, 'The driver limits power to what the country rules allow. In bridge mode use Station WDS with a WDS access point; plain Station cannot bridge.')));
		}
	},

	async Network(view) {
		const [n, d] = [await uciGet('network'), await uciGet('dhcp')];
		const current = (d.lan || {}).ignore === '1' ? 'bridge' : 'router';
		const mode = h('select', null, h('option', {value: 'bridge'}, 'Bridge'), h('option', {value: 'router'}, 'Router'));
		mode.value = current;
		view.append(box('Network mode', row('Mode', mode),
			h('button', {onclick: async () => {
				if (mode.value === current || !confirm('Change network mode now? The connection will drop briefly.')) return;
				await act(() => ubus('linkos', 'netmode', {mode: mode.value}), 'Network mode changed');
			}}, 'Change mode now')),
		box('Management IP',
			field('IP address', 'network', 'lan', 'ipaddr', n, null, {valid: IP}),
			field('Netmask', 'network', 'lan', 'netmask', n, null, {valid: IP}),
			field('Gateway', 'network', 'lan', 'gateway', n, null, {valid: IP}),
			field('DNS server', 'network', 'lan', 'dns', n, null, {valid: IP}),
			field('Disable DHCP server', 'dhcp', 'lan', 'ignore', d, null, {check: true}),
			h('p', {class: 'hint'}, 'VLANs: use Advanced LuCI → Network → Interfaces → Devices → br-lan.')));
	},

	async Advanced(view) {
		const w = await uciGet('wireless');
		for (const radio of sections(w, 'wifi-device')) {
			const name = radio['.name'];
			const iface = sections(w, 'wifi-iface').find((s) => s.device === name);
			if (!iface) continue;
			view.append(box(radio.band === '5g' ? '5 GHz' : '2.4 GHz',
				field('RTS/CTS threshold', 'wireless', name, 'rts', w, null, {valid: NUM}),
				field('Distance / ACK (metres)', 'wireless', name, 'distance', w, null, {valid: NUM}),
				field('Short guard interval (40 MHz)', 'wireless', name, 'short_gi_40', w, null, {check: true, def: '1'}),
				field('Multicast to unicast', 'wireless', iface['.name'], 'multicast_to_unicast', w, null, {check: true})));
		}
		view.append(box('Aggregation and WDS peers', h('p', {class: 'hint'},
			'A-MPDU aggregation is managed by the ath10k firmware. Connected WDS peers appear under Main → Stations.')));
	},

	async Services(view) {
		const [sys, db, lk, wc] = [await uciGet('system'), await uciGet('dropbear'), await uciGet('linkos'), await uciGet('watchcat')];
		const toggle = (name, label) => h('div', {class: 'row'}, h('span', null, label), h('span', null,
			h('button', {onclick: () => act(() => ubus('linkos', 'service', {name, enable: true}), `${label} started`)}, 'On'), ' ',
			h('button', {onclick: () => act(() => ubus('linkos', 'service', {name, enable: false}), `${label} stopped`)}, 'Off')));
		const dog = sections(wc, 'watchcat')[0] || {};
		const host = h('input', {value: dog.pinghosts || '', placeholder: '192.168.1.1'});
		const period = h('input', {value: dog.period || '5m'});
		const setDog = (on) => act(async () => {
			if (on && (!IP.test(host.value) || !/^\d+[smhd]?$/.test(period.value))) throw new Error('Enter a valid IP and period');
			for (const s of sections(wc, 'watchcat')) await ubus('uci', 'delete', {config: 'watchcat', section: s['.name']});
			if (on) await ubus('uci', 'add', {config: 'watchcat', type: 'watchcat',
				values: {mode: 'ping_reboot', pinghosts: host.value, period: period.value, forcedelay: '30'}});
			if ((await ubus('uci', 'changes', {config: 'watchcat'})).changes) await ubus('uci', 'commit', {config: 'watchcat'});
			await ubus('linkos', 'service', {name: 'watchcat', enable: on});
			show('Services');
		}, on ? 'Ping watchdog enabled' : 'Ping watchdog disabled');
		const ntp = sections(sys, 'timeserver')[0];
		const ssh = sections(db, 'dropbear')[0];
		const log = h('pre');
		view.append(
			box('Ping watchdog', row('Host to ping', host), row('Reboot after no reply for', period),
				h('button', {onclick: () => setDog(true)}, 'Enable'), ' ', h('button', {onclick: () => setDog(false)}, 'Disable')),
			box('SNMP and NTP', toggle('snmpd', 'SNMP agent'), toggle('sysntpd', 'NTP client'),
				ntp ? field('NTP server mode', 'system', ntp['.name'], 'enable_server', sys, null, {check: true}) : null,
				h('p', {class: 'hint'}, 'Set the SNMP community in /etc/config/snmpd before enabling on an untrusted network.')),
			box('SSH server', ssh ? field('Port', 'dropbear', ssh['.name'], 'Port', db, null, {valid: NUM}) : 'Not installed',
				ssh ? field('Password login', 'dropbear', ssh['.name'], 'PasswordAuth', db, [['on', 'On'], ['off', 'Off']], {def: 'on'}) : null),
			box('Device discovery (UDP 10001)',
				field('Enabled', 'linkos', 'main', 'discovery', lk, null, {check: true, def: '1'})),
			box('System log', h('button', {onclick: async () => { log.textContent = (await ubus('linkos', 'log')).output || ''; }}, 'Load'), log));
	},

	async System(view) {
		const sys = await uciGet('system');
		const main = sections(sys, 'system')[0];
		const fw = h('input', {type: 'file'}), bk = h('input', {type: 'file', accept: '.gz'});
		const keep = h('input', {type: 'checkbox', checked: true});
		const p1 = h('input', {type: 'password', autocomplete: 'new-password'}), p2 = h('input', {type: 'password', autocomplete: 'new-password'});
		const upload = async (input, path) => {
			if (!input.files[0]) throw new Error('Choose a file first');
			const form = new FormData();
			form.append('sessionid', sid);
			form.append('filename', path);
			form.append('filedata', input.files[0]);
			const r = await fetch('/cgi-bin/cgi-upload', {method: 'POST', body: form});
			if (!r.ok) throw new Error('Upload failed');
		};
		const check = (r) => { if (!r.ok) throw new Error(r.output || 'Failed'); };
		view.append(
			box('Device', field('Device name', 'system', main['.name'], 'hostname', sys, null, {valid: /^[A-Za-z0-9-]{1,63}$/})),
			box('Admin password (root and ubnt)', row('New password', p1), row('Repeat', p2),
				h('button', {onclick: () => act(async () => {
					if (p1.value !== p2.value) throw new Error('Passwords differ');
					check(await ubus('linkos', 'setpassword', {password: p1.value}));
					p1.value = p2.value = '';
				}, 'Password changed')}, 'Change password')),
			box('Firmware upload (sysupgrade)', row('Image', fw), row('Keep settings', keep),
				h('button', {onclick: () => confirm('Flash this image? Do not cut power.') && act(async () => {
					await upload(fw, '/tmp/firmware.bin');
					check(await ubus('linkos', 'flash', {keep: keep.checked}));
				}, 'Flashing. Wait about 3 minutes.')}, 'Upload and flash')),
			box('Configuration backup / restore',
				h('form', {method: 'post', action: '/cgi-bin/cgi-backup'}, h('input', {type: 'hidden', name: 'sessionid', value: sid}),
					h('button', null, 'Download backup')),
				row('Backup file', bk),
				h('button', {onclick: () => confirm('Restore and reboot?') && act(async () => {
					await upload(bk, '/tmp/backup.tar.gz');
					check(await ubus('linkos', 'restore'));
				}, 'Restored. Rebooting.')}, 'Restore')),
			box('Factory defaults', h('button', {class: 'danger', onclick: () => confirm('Erase all settings?') &&
				act(() => ubus('linkos', 'factory_reset'), 'Resetting. The router returns to 192.168.1.20.')}, 'Reset to factory defaults')));
	},
};

function draw(c, data) {
	const g = c.getContext('2d'), max = Math.max(1, ...data.flat());
	g.clearRect(0, 0, c.width, c.height);
	g.fillStyle = '#687782';
	g.fillText(`${max.toFixed(1)} Mbps`, 4, 12);
	['#14b8a6', '#e8890c'].forEach((color, k) => {
		g.strokeStyle = color;
		g.lineWidth = 2;
		g.beginPath();
		data.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](i * c.width / 59, c.height - 4 - p[k] / max * (c.height - 22)));
		g.stroke();
	});
}

/* ---------- actions ---------- */
async function act(fn, ok) {
	say('…');
	try { await fn(); say(ok); } catch (e) { say(`⚠ ${e.message}`); }
}
async function stage() { for (const c of collectors) await c(); }

async function apply() {
	await stage();
	const pending = (await ubus('uci', 'changes')).changes || {};
	if (!Object.keys(pending).length) return say('Nothing to apply');
	/* Changing the management address breaks confirmation from this page. */
	const moving = (pending.network || []).some((c) => ['ipaddr', 'netmask'].includes(c[2]));
	if (moving && !confirm('The IP settings will change with no automatic rollback. Continue?')) return;
	await ubus('uci', 'apply', moving ? {rollback: false} : {rollback: true, timeout: 60});
	if (!moving) {
		say('Applying…');
		for (let i = 0; ; i++) {
			await new Promise((r) => setTimeout(r, 3000));
			try { await ubus('uci', 'confirm'); break; } catch (e) { if (i > 12) throw new Error('Not confirmed; rolled back'); }
		}
	}
	say(moving ? 'Applied. Open the new address.' : 'Applied');
	if (!moving) show(tab);
}

async function header() {
	const [i, c] = await Promise.all([quiet(ubus('system', 'info'), null), quiet(ubus('linkos', 'cpu'), null)]);
	if (i && i.memory) {
		const up = i.uptime;
		$('#uptime').textContent = `Uptime ${Math.floor(up / 86400)}d ${Math.floor(up / 3600) % 24}h ${Math.floor(up / 60) % 60}m`;
		const used = 100 * (1 - (i.memory.available ?? i.memory.free) / i.memory.total);
		$('#ram').value = used;
		$('#ramtxt').textContent = `${used.toFixed(0)}%`;
	}
	if (c) {
		if (prev.cpu && c.total > prev.cpu.total) {
			const load = 100 * (1 - (c.idle - prev.cpu.idle) / (c.total - prev.cpu.total));
			$('#cpu').value = load;
			$('#cputxt').textContent = `${load.toFixed(0)}%`;
		}
		cpuPrev = c;
	}
}
let cpuPrev = null;

async function show(name) {
	clearTimeout(timer);
	const mine = ++render;
	tab = name;
	collectors = [];
	history = [];
	prev = {cpu: cpuPrev};
	document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
	const view = h('main', {id: 'view'});
	$('#view').replaceWith(view);
	const update = await TABS[name](view);
	const tick = async () => {
		if (mine !== render || !sid) return;
		prev.cpu = cpuPrev;
		await header();
		if (update && mine === render) await update();
		if (mine === render && sid) timer = setTimeout(tick, 3000);
	};
	tick();
}

function setLang(lang) {
	localStorage_set('lang', lang);
	document.documentElement.lang = lang;
	document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
	const en = {terms: 'I agree to use this device within the radio rules of my country', Apply: 'Apply changes', Discard: 'Discard'};
	document.querySelectorAll('[data-t]').forEach((el) => {
		el.textContent = lang === 'ar' ? AR[el.dataset.t] : en[el.dataset.t] || el.dataset.t;
	});
}

function logout() {
	sid = null;
	clearTimeout(timer);
	$('#app').hidden = true;
	$('#login').hidden = false;
	document.body.className = 'auth';
}

async function login(ev) {
	ev.preventDefault();
	$('#loginerr').textContent = '';
	if (!$('#terms').checked) { $('#loginerr').textContent = 'Please accept the terms'; return; }
	try {
		const r = await ubus('session', 'login', {username: $('#user').value, password: $('#pass').value, timeout: 1800});
		sid = r.ubus_rpc_session;
	} catch (e) {
		$('#loginerr').textContent = 'Login failed';
		return;
	}
	$('#pass').value = '';
	$('#login').hidden = true;
	$('#app').hidden = false;
	document.body.className = '';
	$('#tabs').replaceChildren(...Object.keys(TABS).map((n) => h('button', {'data-tab': n, onclick: () => show(n)}, t(n))));
	const country = $('#country').value;
	if (country) {
		const radios = sections(await uciGet('wireless'), 'wifi-device').filter((s) => s.country !== country);
		if (radios.length && confirm(`Set the wireless country to ${country} and apply?`)) {
			await act(async () => {
				for (const s of radios) await ubus('uci', 'set', {config: 'wireless', section: s['.name'], values: {country}});
				collectors = [];
				await apply();
			}, 'Country updated');
		}
	}
	show('Main');
}

$('#country').append(h('option', {value: ''}, '— keep current —'), ...COUNTRIES.map((c) => h('option', {value: c}, c)));
$('#lang').value = localStorage_get('lang') || 'en';
$('#lang').addEventListener('change', (e) => setLang(e.target.value));
$('#login').addEventListener('submit', login);
$('#save').addEventListener('click', () => act(stage, 'Saved. Press Apply to activate.').then(() => show(tab)));
$('#apply').addEventListener('click', () => apply().catch((e) => say(`⚠ ${e.message}`)));
$('#discard').addEventListener('click', () => act(async () => {
	const changes = (await ubus('uci', 'changes')).changes || {};
	for (const config of Object.keys(changes)) await ubus('uci', 'revert', {config});
	await show(tab);
}, 'Discarded'));
$('#reboot').addEventListener('click', () => confirm('Reboot now?') && act(() => ubus('system', 'reboot'), 'Rebooting…'));
$('#logout').addEventListener('click', () => { quiet(ubus('session', 'destroy')); logout(); });
setLang($('#lang').value);
document.body.className = 'auth';
