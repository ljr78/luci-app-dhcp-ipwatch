'use strict';
'require view';
'require rpc';
'require ui';
'require dom';

var callList  = rpc.declare({ object: 'dhcp_ipwatch', method: 'list' });
var callClear = rpc.declare({ object: 'dhcp_ipwatch', method: 'clear' });

var STALE_DAYS = 30;

function pad2(n) {
	return (n < 10 ? '0' : '') + n;
}

function fmtTime(ts) {
	if (!ts)
		return '-';
	var d = new Date(ts * 1000);
	return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' '
		+ pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function fmtSpan(sec) {
	sec = Math.abs(Math.floor(sec));
	var d = Math.floor(sec / 86400),
	    h = Math.floor((sec % 86400) / 3600),
	    m = Math.floor((sec % 3600) / 60);

	if (d > 0)
		return d + ' 天' + (h > 0 ? ' ' + h + ' 小时' : '');
	if (h > 0)
		return h + ' 小时' + (m > 0 ? ' ' + m + ' 分钟' : '');
	if (m > 0)
		return m + ' 分钟';
	return sec + ' 秒';
}

function fmtLeft(expiry, now) {
	if (!expiry)
		return '-';
	if (expiry <= now)
		return '已过期 ' + fmtSpan(now - expiry);
	return '剩余 ' + fmtSpan(expiry - now);
}

function fmtInterval(sec) {
	if (sec >= 3600)
		return (Math.round(sec / 3600 * 10) / 10) + ' 小时';
	return Math.round(sec / 60) + ' 分钟';
}

function daysSince(ts, now) {
	if (!ts)
		return Infinity;
	return (now - ts) / 86400;
}

return view.extend({
	load: function() {
		return callList().then(function(res) {
			return res;
		}, function(err) {
			return { ok: false, error: (err && err.message) ? err.message : String(err) };
		});
	},

	matches: function(e, q, mode) {
		if (mode === 'online' && !e.leased)
			return false;
		if (mode === 'stale' && (e.leased || !e.last || daysSince(e.last, this.now) < STALE_DAYS))
			return false;
		if (mode === 'unused' && !(e.bound && !e.last))
			return false;
		if (!q)
			return true;
		return (e.mac + ' ' + (e.ip || '') + ' ' + (e.host || '')).toLowerCase().indexOf(q) >= 0;
	},

	renderTable: function(data) {
		var self = this,
		    now = data.now || Math.floor(Date.now() / 1000),
		    q = (this.filterInput && this.filterInput.value || '').trim().toLowerCase(),
		    rows = (data.entries || []).slice();

		this.now = now;

		rows.sort(function(a, b) {
			if (a.leased !== b.leased)
				return a.leased ? -1 : 1;
			return (b.last || 0) - (a.last || 0);
		});

		var shown = rows.filter(function(e) { return self.matches(e, q, self.mode); });

		var tbody = E('tbody', {}, shown.map(function(e) {
			var days = daysSince(e.last, now),
			    badge;

			if (e.leased)
				badge = E('span', { 'class': 'dhcp-ipwatch-badge ok' }, [ '在线' ]);
			else if (!e.last)
				badge = E('span', { 'class': 'dhcp-ipwatch-badge off' }, [ '从未出现' ]);
			else if (days >= STALE_DAYS)
				badge = E('span', { 'class': 'dhcp-ipwatch-badge stale' }, [ fmtSpan(days * 86400) + '未出现' ]);
			else
				badge = E('span', { 'class': 'dhcp-ipwatch-badge off' }, [ fmtSpan(now - e.last) + '前' ]);

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, [
					E('strong', {}, [ e.host || '未知设备' ]),
					e.bound
						? E('span', { 'class': 'dhcp-ipwatch-badge bind' }, [ '静态绑定' ])
						: E('span', { 'class': 'dhcp-ipwatch-badge off' }, [ '无绑定' ]),
					E('br'),
					E('span', { 'class': 'dhcp-ipwatch-mac' }, [ e.mac || '-' ])
				]),
				E('td', { 'class': 'td' }, [
					E('span', { 'class': 'dhcp-ipwatch-ip' }, [ e.now_ip || e.ip || '-' ]),
					(e.bound && e.static_ip && e.now_ip && e.static_ip != e.now_ip)
						? E('div', { 'class': 'dhcp-ipwatch-sub' }, [ '绑定 ' + e.static_ip ])
						: ''
				]),
				E('td', { 'class': 'td' }, [
					E('div', {}, [ e.last ? fmtTime(e.last) : '从未记录' ]),
					E('div', { 'class': 'dhcp-ipwatch-sub' }, [
						e.last ? ('距现在 ' + fmtSpan(now - e.last)) : (e.bound ? '绑定后没来过' : '')
					])
				]),
				E('td', { 'class': 'td' }, [
					E('div', {}, [ fmtTime(e.expiry) ]),
					E('div', { 'class': 'dhcp-ipwatch-sub' }, [ fmtLeft(e.expiry, now) ])
				]),
				E('td', { 'class': 'td' }, [ badge ])
			]);
		}));

		if (!shown.length)
			tbody = E('tbody', {}, [
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'colspan': 5, 'style': 'text-align:center;color:#888;padding:24px' },
						[ (q || this.mode !== 'all') ? '没有符合条件的设备' : '暂无记录，等待设备获取 DHCP 地址' ])
				])
			]);

		return E('table', { 'class': 'table' }, [
			E('thead', { 'class': 'thead' }, [
				E('tr', { 'class': 'tr' }, [
					E('th', { 'class': 'th' }, [ '设备' ]),
					E('th', { 'class': 'th' }, [ '当前 IP' ]),
					E('th', { 'class': 'th' }, [ '最后下发时间' ]),
					E('th', { 'class': 'th' }, [ '当前租约到期' ]),
					E('th', { 'class': 'th' }, [ '状态' ])
				])
			]),
			tbody
		]);
	},

	renderSummary: function(data) {
		var now = data.now || Math.floor(Date.now() / 1000),
		    rows = data.entries || [],
		    total = rows.length,
		    online = rows.filter(function(e) { return e.leased; }).length,
		    bound = rows.filter(function(e) { return e.bound; }).length,
		    unused = rows.filter(function(e) { return e.bound && !e.last; }).length,
		    stale = rows.filter(function(e) {
			    return !e.leased && e.last && daysSince(e.last, now) >= STALE_DAYS;
		    }).length;

		if (data.ok === false)
			return E('div', { 'class': 'dhcp-ipwatch-note warn' }, [
				'无法读取记录：' + (data.error || '未知错误'),
				E('br'),
				'请确认 rpcd 已加载本插件后端（/etc/init.d/rpcd restart），日志见 logread。'
			]);

		var notes = [];
		notes.push(E('div', { 'class': 'dhcp-ipwatch-summary' }, [
			E('div', {}, [
				'共 ', E('strong', {}, [ String(total) ]), ' 台设备：在线 ',
				E('strong', {}, [ String(online) ]), ' 台，静态绑定 ',
				E('strong', {}, [ String(bound) ]), ' 台，超 ' + STALE_DAYS + ' 天未出现 ',
				E('strong', {}, [ String(stale) ]), ' 台，绑定后从未出现 ',
				E('strong', {}, [ String(unused) ]), ' 台。'
			]),
			data.version
				? E('span', { 'class': 'dhcp-ipwatch-ver' }, [ 'v' + data.version ])
				: E('span')
		]));

		if (data.running === false)
			notes.push(E('div', { 'class': 'dhcp-ipwatch-note warn' }, [
				'记录服务没有在跑（最近一次扫描：' + (data.last_scan ? fmtTime(data.last_scan) : '从未') + '）。',
				E('br'),
				'SSH 里执行 /etc/init.d/dhcp-ipwatch enable && /etc/init.d/dhcp-ipwatch start'
			]));

		notes.push(E('div', { 'class': 'dhcp-ipwatch-sub' }, [
			'时间 = 这台设备最后一次拿到/续到地址的时刻（续租也算活跃）。数据来源 ',
			data.lease_file || '未知',
			' · 最近扫描 ' + (data.last_scan ? fmtTime(data.last_scan) : '-') +
			' · 最近落盘 ' + (data.last_save ? fmtTime(data.last_save) : '-') +
			' · 落盘间隔 ' + fmtInterval(data.save_interval || 0)
		]));

		return E('div', {}, notes);
	},

	renderTabs: function() {
		var self = this,
		    defs = [
			    [ 'all', '全部' ],
			    [ 'online', '在线' ],
			    [ 'stale', STALE_DAYS + ' 天没来' ],
			    [ 'unused', '绑定未使用' ]
		    ];

		return E('div', { 'class': 'dhcp-ipwatch-tabs' }, defs.map(function(d) {
			return E('button', {
				'class': 'cbi-button cbi-button-neutral' + (self.mode === d[0] ? ' active' : ''),
				'click': function(ev) {
					self.mode = d[0];
					dom.content(self.tabsEl, self.renderTabs());
					dom.content(self.tableEl, self.renderTable(self.data));
					if (ev) ev.preventDefault();
					return false;
				}
			}, [ d[1] ]);
		}));
	},

	refresh: function() {
		var self = this;
		return callList().then(function(res) {
			self.data = res;
			dom.content(self.summaryEl, self.renderSummary(res));
			dom.content(self.tableEl, self.renderTable(res));
			return res;
		}, function(err) {
			var res = { ok: false, error: (err && err.message) ? err.message : String(err) };
			dom.content(self.summaryEl, self.renderSummary(res));
			return res;
		});
	},

	handleRefresh: function(ev) {
		if (ev) ev.preventDefault();
		this.refresh().then(function() {
			ui.addTimeLimitedNotification(null, E('p', {}, [ '已刷新' ]), 2000, 'info');
		});
		return false;
	},

	handleClear: function(ev) {
		var self = this;
		if (ev) ev.preventDefault();
		if (!confirm('确定清空所有记录？清空后会按当前租约重新采集时间。'))
			return false;

		return callClear().then(function() {
			return new Promise(function(resolve) { window.setTimeout(resolve, 1500); });
		}).then(function() {
			return self.refresh();
		}).then(function() {
			ui.addTimeLimitedNotification(null, E('p', {}, [ '记录已清空' ]), 2000, 'info');
		}).then(null, function(err) {
			ui.addNotification(null, E('p', {}, [ '清空失败：' + ((err && err.message) ? err.message : String(err)) ]), 'error');
		});
	},

	render: function(data) {
		var self = this;

		this.data = data || { ok: false, error: 'no data' };
		this.mode = 'all';
		this.now = this.data.now || Math.floor(Date.now() / 1000);

		this.filterInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'placeholder': '按设备名 / MAC / IP 过滤',
			'style': 'max-width:240px',
			'input': function() { dom.content(self.tableEl, self.renderTable(self.data)); }
		});

		this.summaryEl = E('div', { 'class': 'cbi-section' }, [ this.renderSummary(this.data) ]);
		this.tabsEl = E('div', {}, [ this.renderTabs() ]);
		this.tableEl = E('div', {}, [ this.renderTable(this.data) ]);

		return E('div', { 'class': 'dhcp-ipwatch cbi-section' }, [
			this.summaryEl,
			E('div', { 'class': 'cbi-section' }, [
				E('div', { 'style': 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px' }, [
					this.tabsEl,
					E('span', { 'style': 'flex:1' }),
					this.filterInput,
					E('button', {
						'class': 'cbi-button cbi-button-action',
						'click': ui.createHandlerFn(this, 'handleRefresh')
					}, [ '刷新' ]),
					E('button', {
						'class': 'cbi-button cbi-button-reset',
						'click': ui.createHandlerFn(this, 'handleClear')
					}, [ '清空记录' ])
				]),
				this.tableEl
			]),
			E('style', {}, [
				'.dhcp-ipwatch-mac{font-family:monospace;font-size:90%;color:#777}',
				'.dhcp-ipwatch-ip{font-family:monospace}',
				'.dhcp-ipwatch-sub{font-size:90%;color:#888}',
				'.dhcp-ipwatch-summary{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}',
				'.dhcp-ipwatch-ver{font-size:90%;color:#999;white-space:nowrap;font-variant-numeric:tabular-nums}',
				'.dhcp-ipwatch-badge{padding:1px 7px;border-radius:10px;font-size:88%;margin-left:6px}',
				'.dhcp-ipwatch-badge.ok{background:rgba(76,175,80,.16);color:#2e7d32}',
				'.dhcp-ipwatch-badge.off{background:rgba(158,158,158,.18);color:#616161}',
				'.dhcp-ipwatch-badge.stale{background:rgba(244,67,54,.14);color:#c62828}',
				'.dhcp-ipwatch-badge.warn{background:rgba(255,152,0,.16);color:#e65100}',
				'.dhcp-ipwatch-badge.bind{background:rgba(33,150,243,.12);color:#1565c0}',
				'.dhcp-ipwatch-tabs{display:flex;gap:6px;flex-wrap:wrap}',
				'.dhcp-ipwatch-tabs .cbi-button.active{background:#1565c0;color:#fff;border-color:#1565c0}',
				'.dhcp-ipwatch-note{margin:8px 0;padding:8px 10px;border-radius:4px;font-size:95%}',
				'.dhcp-ipwatch-note.warn{background:rgba(255,152,0,.14);border-left:3px solid #ff9800}'
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
