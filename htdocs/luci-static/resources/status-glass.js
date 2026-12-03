'use strict';
'require baseclass';
'require rpc';
'require fs';

var callSystemInfo = rpc.declare({
	object: 'system',
	method: 'info'
});

var callInterfaceDump = rpc.declare({
	object: 'network.interface',
	method: 'dump',
	expect: { 'interface': [] }
});

var callDeviceStatus = rpc.declare({
	object: 'network.device',
	method: 'status',
	params: ['name']
});

return baseclass.extend({
	prevStats: null,
	prevTime: null,
	netDevice: null,
	netLabel: null,
	netPending: false,
	netRetryAt: 0,
	linkSpeed: null,
	numCores: 1,

	__init__: function() {
		var self = this;
		/* Detect core count once so load average can be converted to %. */
		L.resolveDefault(fs.read('/proc/cpuinfo'), '').then(function(text) {
			var m = text.match(/^processor\s*:/gm);
			self.numCores = (m && m.length) || 1;
		});
		this.setupIndicators();
	},

	icons: {
		cpu:    '<svg xmlns="http://www.w3.org/2000/svg" class="indicator-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 9 4 4 7 11 10 2 13 9"/></svg>',
		ram:    '<svg xmlns="http://www.w3.org/2000/svg" class="indicator-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 3 H13 V10 H8 V9 H6 V10 H1 Z"/><rect x="2.2" y="4.5" width="2" height="3"/><rect x="6" y="4.5" width="2" height="3"/><rect x="9.8" y="4.5" width="2" height="3"/><line x1="2" y1="10" x2="2" y2="11.5"/><line x1="4" y1="10" x2="4" y2="11.5"/><line x1="10" y1="10" x2="10" y2="11.5"/><line x1="12" y1="10" x2="12" y2="11.5"/></svg>',
		net:    '<svg xmlns="http://www.w3.org/2000/svg" class="indicator-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="1" x2="7" y2="13"/><polyline points="3 4 7 1 11 4"/><polyline points="3 10 7 13 11 10"/></svg>',
		uptime: '<svg xmlns="http://www.w3.org/2000/svg" class="indicator-icon" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="6"/><polyline points="7 3 7 7 10 9"/></svg>'
	},

	makeIcon: function(name) {
		var markup = this.icons[name];
		if (!markup) return document.createTextNode('');
		var doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
		return document.importNode(doc.documentElement, true);
	},

	createIndicator: function(name, title) {
		var el = document.createElement('span');
		el.setAttribute('data-indicator', name);
		el.title = title;
		el.appendChild(this.makeIcon(name));
		var val = document.createElement('span');
		val.className = 'indicator-value';
		/* Restore last known value from session to avoid flash of "--" on page nav */
		var cached = null;
		try { cached = sessionStorage.getItem('glass-status-' + name); } catch(e) {}
		val.textContent = cached || '--';
		el.appendChild(val);
		return el;
	},

	setLevel: function(el, level) {
		el.setAttribute('data-level', level);
	},

	setupIndicators: function() {
		this.container = document.getElementById('status-indicators');
		if (!this.container) return;

		this.cpuEl = this.createIndicator('cpu', _('CPU Load'));
		this.ramEl = this.createIndicator('ram', _('Memory Usage'));
		this.uptimeEl = this.createIndicator('uptime', _('Uptime'));

		this.container.appendChild(this.cpuEl);
		this.container.appendChild(this.ramEl);
		this.container.appendChild(this.uptimeEl);

		this.fetchAndUpdate();
		setInterval(L.bind(this.fetchAndUpdate, this), 5000);
	},

	fetchAndUpdate: function() {
		var self = this;

		L.resolveDefault(callSystemInfo(), {}).then(function(info) {
			self.updateSystem(info);
		});

		/* Retry detection until a usable device is found (netPending guards
		   against overlapping lookups); poll once it is resolved. */
		if (!this.netDevice && !this.netPending && Date.now() >= this.netRetryAt) {
			this.netPending = true;
			L.resolveDefault(callInterfaceDump(), []).then(function(ifaces) {
				var wanDev = null;

				/* 1. Prefer canonical wan / wan6 */
				for (var i = 0; i < ifaces.length; i++) {
					var n = ifaces[i].interface;
					if (n === 'wan' || n === 'wan6') {
						wanDev = ifaces[i].l3_device || ifaces[i].device || null;
						if (wanDev) break;
					}
				}

				/* 2. Fallback: interface carrying the default route */
				if (!wanDev) {
					for (var i = 0; i < ifaces.length; i++) {
						if (ifaces[i].route && ifaces[i].route.length) {
							for (var j = 0; j < ifaces[i].route.length; j++) {
								var r = ifaces[i].route[j];
								if ((r.target === '0.0.0.0' && r.mask === 0) ||
								    (r.target === '::' && r.mask === 0)) {
									wanDev = ifaces[i].l3_device || ifaces[i].device || null;
									break;
								}
							}
						}
						if (wanDev) break;
					}
				}

				/* 3. Fallback: first non-loopback interface with a real device
				      that is not the LAN bridge's pure management port.
				      Skip 'loopback' and prefer devices whose name looks like a
				      physical NIC (eth*, en*, wwan*, usb*, ppp*, ...) */
				if (!wanDev) {
					var candidate = null;
					for (var i = 0; i < ifaces.length; i++) {
						var iface = ifaces[i];
						if (iface.interface === 'loopback') continue;
						var dev = iface.l3_device || iface.device;
						if (!dev || dev === 'lo') continue;
						if (/^(eth|en|wwan|usb|ppp|rmnet|cdc)/.test(dev)) {
							wanDev = dev;
							break;
						}
						if (!candidate) candidate = dev;
					}
					if (!wanDev) wanDev = candidate;
				}

				self.resolvePhysicalDevice(wanDev || 'eth0');
			});
		} else if (this.netDevice) {
			this.pollNetwork();
		}
	},

	resolvePhysicalDevice: function(devName) {
		var self = this;
		L.resolveDefault(callDeviceStatus(devName), {}).then(function(dev) {
			if (!dev) {
				/* No usable device: back off instead of dumping the whole
				   interface table on every 5s tick. */
				self.netPending = false;
				self.netRetryAt = Date.now() + 60000;
				return;
			}
			var members = dev['bridge-members'];
			if (dev.type === 'bridge' && members && members.length > 0) {
				/* Bridge stats only count management traffic;
				   use first physical port for real forwarded stats */
				self.netDevice = members[0];
			} else if (dev.statistics) {
				self.netDevice = devName;
			}
			if (!self.netDevice) {
				self.netPending = false;
				self.netRetryAt = Date.now() + 60000;
				return;
			}

			/* Query physical port for link speed and DSA info */
			L.resolveDefault(callDeviceStatus(self.netDevice), {}).then(function(phys) {
				if (phys && phys.speed) {
					var m = String(phys.speed).match(/^(\d+)/);
					if (m) self.linkSpeed = parseInt(m[1], 10);
				}
				/* DSA port with hardware offload: per-port counters miss
				   offloaded flows; use the conduit (switch master) instead */
				if (phys && phys.devtype === 'dsa' && phys['hw-tc-offload'] && phys.conduit) {
					self.netLabel = self.netDevice;
					self.netDevice = phys.conduit;
				}
				if (!self.netEl) {
					self.netEl = self.createIndicator('net', _('Throughput'));
					self.container.insertBefore(self.netEl, self.uptimeEl);
				}
				self.netPending = false;
				self.pollNetwork();
			});
		});
	},

	pollNetwork: function() {
		var self = this;
		L.resolveDefault(callDeviceStatus(this.netDevice), {}).then(function(dev) {
			self.updateNetwork(dev);
		});
	},

	updateSystem: function(info) {
		if (!info) return;

		if (info.load) {
			var load1 = info.load[0] / 65536;
			var load5 = (info.load[1] / 65536).toFixed(2);
			var load15 = (info.load[2] / 65536).toFixed(2);
			var pct = Math.min(load1 / this.numCores, 1) * 100;
			var pctStr = pct.toFixed(0) + '%';

			this.cpuEl.querySelector('.indicator-value').textContent = pctStr;
			try { sessionStorage.setItem('glass-status-cpu', pctStr); } catch(e) {}
			this.cpuEl.title = _('CPU') + ': ' + pctStr + ' (' + _('load') + ' ' + load1.toFixed(2) +
				' / ' + load5 + ' / ' + load15 + ' / ' + this.numCores +
				' ' + (this.numCores === 1 ? _('core') : _('cores')) + ')';

			var level = pct < 60 ? 'ok' : pct < 85 ? 'warn' : 'crit';
			this.setLevel(this.cpuEl, level);
		}

		if (info.memory) {
			var total = info.memory.total;
			var avail = info.memory.available || info.memory.free;
			var used = total - avail;
			var pct = (used / total * 100).toFixed(0);
			this.ramEl.querySelector('.indicator-value').textContent = pct + '%';
			try { sessionStorage.setItem('glass-status-ram', pct + '%'); } catch(e) {}
			this.ramEl.title = _('RAM') + ': ' + this.formatBytes(used) + ' / ' + this.formatBytes(total) + ' (' + pct + '% ' + _('used') + ')';

			var level = pct < 60 ? 'ok' : pct < 85 ? 'warn' : 'crit';
			this.setLevel(this.ramEl, level);
		}

		if (info.uptime) {
			this.uptimeEl.querySelector('.indicator-value').textContent = this.formatUptime(info.uptime);
			try { sessionStorage.setItem('glass-status-uptime', this.formatUptime(info.uptime)); } catch(e) {}
			this.uptimeEl.title = _('Uptime') + ': ' + this.formatUptimeFull(info.uptime);
		}
	},

	updateNetwork: function(dev) {
		if (!dev || !dev.statistics || !this.netEl) return;

		var now = Date.now() / 1000;
		var rx = dev.statistics.rx_bytes || 0;
		var tx = dev.statistics.tx_bytes || 0;

		if (this.prevStats && this.prevTime) {
			var dt = now - this.prevTime;
			if (dt > 0) {
				var rxSpeed = (rx - this.prevStats.rx) / dt;
				var txSpeed = (tx - this.prevStats.tx) / dt;
				if (rxSpeed < 0) rxSpeed = 0;
				if (txSpeed < 0) txSpeed = 0;
				var netText = '\u2193' + this.formatSpeed(rxSpeed) + ' \u2191' + this.formatSpeed(txSpeed);
				this.netEl.querySelector('.indicator-value').textContent = netText;
				try { sessionStorage.setItem('glass-status-net', netText); } catch(e) {}
				var tip = (this.netLabel || this.netDevice) + ': \u2193 ' + this.formatSpeedFull(rxSpeed) + ' / \u2191 ' + this.formatSpeedFull(txSpeed);
				if (this.linkSpeed)
					tip += ' (' + _('Link') + ': ' + (this.linkSpeed >= 1000 ? (this.linkSpeed / 1000) + ' Gbps' : this.linkSpeed + ' Mbps') + ')';
				this.netEl.title = tip;

				var peak = Math.max(rxSpeed, txSpeed);
				var level = peak < 1048576 ? 'ok' : peak < 52428800 ? 'active' : 'busy';
				this.setLevel(this.netEl, level);
			}
		}

		this.prevStats = { rx: rx, tx: tx };
		this.prevTime = now;
	},

	formatUptime: function(s) {
		var d = Math.floor(s / 86400);
		var h = Math.floor((s % 86400) / 3600);
		var m = Math.floor((s % 3600) / 60);
		if (d > 0) return d + 'd ' + h + 'h';
		return h + 'h ' + m + 'm';
	},

	formatUptimeFull: function(s) {
		var d = Math.floor(s / 86400);
		var h = Math.floor((s % 86400) / 3600);
		var m = Math.floor((s % 3600) / 60);
		var parts = [];
		if (d > 0) parts.push(d + ' ' + (d === 1 ? _('day') : _('days')));
		if (h > 0) parts.push(h + ' ' + (h === 1 ? _('hour') : _('hours')));
		if (m > 0) parts.push(m + ' ' + (m === 1 ? _('min') : _('mins')));
		return parts.join(', ') || '< 1 ' + _('min');
	},

	formatBytes: function(bytes) {
		if (bytes >= 1073741824)
			return (bytes / 1073741824).toFixed(1) + ' GB';
		if (bytes >= 1048576)
			return (bytes / 1048576).toFixed(0) + ' MB';
		return (bytes / 1024).toFixed(0) + ' KB';
	},

	formatSpeed: function(bytesPerSec) {
		var bits = bytesPerSec * 8;
		if (bits >= 1000000000)
			return (bits / 1000000000).toFixed(1) + 'G';
		if (bits >= 1000000)
			return (bits / 1000000).toFixed(1) + 'M';
		if (bits >= 1000)
			return (bits / 1000).toFixed(1) + 'K';
		return Math.round(bits) + 'b';
	},

	formatSpeedFull: function(bytesPerSec) {
		var bits = bytesPerSec * 8;
		if (bits >= 1000000000)
			return (bits / 1000000000).toFixed(1) + ' Gbps';
		if (bits >= 1000000)
			return (bits / 1000000).toFixed(1) + ' Mbps';
		if (bits >= 1000)
			return (bits / 1000).toFixed(1) + ' kbps';
		return Math.round(bits) + ' bps';
	}
});
