'use strict';

// rpcd 后端：给 LuCI 页面提供 DHCP 记录（读取 / 清空）
// 数据由 /usr/sbin/dhcp-ipwatch 维护：
//   /etc/dhcp-ipwatch/hosts.db   权威记录（MAC / IP / 名称 / 最后时间）
//   /tmp/dhcp-ipwatch/bindings   静态 IP 绑定清单（MAC / IP / 名称）
//   /tmp/dhcp-ipwatch/status     运行状态
//   /tmp/dhcp.leases             实时租约（只用来算"现在在线"和租约到期）
//
// 注意：rpcd 的 ucode 后端要求返回值是「顶层键 = ubus 对象名，其下 = 方法表」，
// 方法表里每个方法必须有 call 函数；写成 { list: {...} } 会被 rpcd 直接跳过，
// 前端就会报 "Object not found"。

import { readfile, writefile, access } from 'fs';

const DB       = '/etc/dhcp-ipwatch/hosts.db';
const RUN      = '/tmp/dhcp-ipwatch';
const STATUS   = RUN + '/status';
const SAVED    = RUN + '/saved';
const BINDINGS = RUN + '/bindings';
const MARK     = RUN + '/reload';
const VERSION  = '/usr/share/dhcp-ipwatch/version';

function slurp(path) {
	if (!access(path))
		return null;
	return readfile(path);
}

function lower(s) {
	s = (s == null) ? '' : s + '';
	let out = '';
	for (let i = 0; i < length(s); i++) {
		let c = substr(s, i, 1);
		out += (c >= 'A' && c <= 'Z')
			? substr('abcdefghijklmnopqrstuvwxyz', ord(c) - ord('A'), 1)
			: c;
	}
	return out;
}

function read_status() {
	let txt = slurp(STATUS), st = {};
	if (!txt)
		return st;

	let lines = split(txt, '\n');
	for (let i = 0; i < length(lines); i++) {
		let f = split(lines[i], '\t');
		if (length(f) >= 2)
			st[f[0]] = f[1];
	}
	return st;
}

function read_db() {
	let txt = slurp(DB), out = [], saved = 0;
	if (!txt)
		return { saved: 0, entries: out };

	let lines = split(txt, '\n');
	for (let i = 0; i < length(lines); i++) {
		let line = lines[i];
		if (line == '')
			continue;
		if (substr(line, 0, 1) == '#') {
			let h = split(line, '\t');
			if (h[0] == '#saved_at')
				saved = +(h[1] || 0);
			continue;
		}
		let f = split(line, '\t');
		if (length(f) < 4 || f[0] == '')
			continue;   // 残缺行（缺时间戳）直接跳过
		push(out, {
			mac:  f[0],
			ip:   f[1] || '',
			host: f[2] || '',
			last: +(f[3] || 0)
		});
	}
	return { saved: saved, entries: out };
}

function read_bindings() {
	let txt = slurp(BINDINGS), out = [], map = {};
	if (!txt)
		return { list: out, map: map };

	let lines = split(txt, '\n');
	for (let i = 0; i < length(lines); i++) {
		let f = split(lines[i], '\t');
		if (length(f) < 2 || f[0] == '')
			continue;
		let b = { mac: f[0], ip: f[1], host: f[2] || '' };
		push(out, b);
		map[b.mac] = b;
	}
	return { list: out, map: map };
}

function read_leases(path) {
	let map = {}, txt = path ? slurp(path) : null;
	if (!txt)
		return map;

	let lines = split(txt, '\n');
	for (let i = 0; i < length(lines); i++) {
		let f = split(lines[i], ' ');
		if (length(f) < 3)
			continue;
		map[lower(f[1])] = { expiry: +(f[0] || 0), ip: f[2], host: (f[3] && f[3] != '*') ? f[3] : '' };
	}
	return map;
}

function list_records() {
	let st = read_status();
	let db = read_db();
	let bnd = read_bindings();
	let leases = read_leases(st.lease_file || '');
	let now = time();
	let out = [], seen = {};

	for (let i = 0; i < length(db.entries); i++) {
		let e = db.entries[i];
		let b = bnd.map[e.mac];
		e.bound = (b != null);
		e.static_ip = b ? b.ip : '';
		if (!e.host && b)
			e.host = b.host;
		seen[e.mac] = 1;
		push(out, e);
	}

	// 有静态绑定但从未拿到过地址的设备也列出来，方便判断要不要回收绑定
	for (let i = 0; i < length(bnd.list); i++) {
		let b = bnd.list[i];
		if (seen[b.mac])
			continue;
		seen[b.mac] = 1;
		push(out, {
			mac: b.mac, ip: b.ip, host: b.host, last: 0,
			bound: true, static_ip: b.ip
		});
	}

	for (let i = 0; i < length(out); i++) {
		let e = out[i];
		let live = leases[e.mac];
		e.leased = (live != null && live.expiry > now);
		e.expiry = e.leased ? live.expiry : 0;
		e.now_ip = e.leased ? live.ip : '';
		if (e.leased && !e.host && live.host)
			e.host = live.host;
	}

	let last_scan = +(st.last_scan || 0);
	let poll = +(st.poll || 3);
	let running = (last_scan > 0 && (now - last_scan) <= (poll * 5 + 30));

	let ver = slurp(VERSION) || '';
	ver = trim(ver);

	return {
		ok: true,
		version: ver,
		now: now,
		saved_at: db.saved,
		last_scan: last_scan,
		last_save: +(st.last_save || 0),
		poll: poll,
		save_interval: +(st.save_interval || 14400),
		running: running,
		enabled: (st.enabled != '0'),
		lease_file: st.lease_file || '',
		entries: out
	};
}

let methods = {
	list: {
		call: function() {
			return list_records();
		}
	},

	clear: {
		call: function() {
			let now = time();
			writefile(DB, '#saved_at\t' + now + '\n');
			writefile(SAVED, '');
			writefile(MARK, '1\n');
			return { ok: true };
		}
	}
};

return { dhcp_ipwatch: methods };
