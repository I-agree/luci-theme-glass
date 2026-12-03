'use strict';
'require view';
'require form';
'require uci';
'require fs';

function htmlEscape(s) {
	return String(s).replace(/[&<>"']/g, function(c) {
		return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
	});
}

return view.extend({
	load: function () {
		return Promise.all([
			uci.load('glass'),
			L.resolveDefault(fs.list('/www/luci-static/glass/background'), [])
		]);
	},

	render: function (data) {
		/* header.ut only ever picks a file literally named bg.<ext>, so the
		   status shown here must describe that exact file, not any image. */
		var bgCandidates = ['bg.jpg', 'bg.jpeg', 'bg.png', 'bg.gif', 'bg.webp', 'bg.mp4', 'bg.webm'];
		var fileMap = {};
		(data[1] || []).forEach(function(f) {
			if (f && typeof f.name === 'string')
				fileMap[f.name.toLowerCase()] = f.name;
		});
		var bgName = null;
		for (var i = 0; i < bgCandidates.length; i++) {
			if (fileMap[bgCandidates[i]]) {
				bgName = fileMap[bgCandidates[i]];
				break;
			}
		}
		var hasBg = bgName !== null;

		var m, s, o;

		m = new form.Map('glass', _('Glass Theme'),
			_('Configure the appearance of the Glass theme. Changes take effect after saving and refreshing the page.'));

		/* ── General ── */
		s = m.section(form.NamedSection, 'global', 'global', _('General'));
		s.anonymous = true;

		o = s.option(form.ListValue, 'mode', _('Theme mode'),
			_('Controls the overall appearance. "Normal" follows the system preference.'));
		o.value('normal', _('Auto (follow system)'));
		o.value('light', _('Light'));
		o.value('dark', _('Dark'));
		o.default = 'normal';

		o = s.option(form.Flag, 'mascot', _('Mascot widget'),
			_('Enable interactive steamed bun mascot widgets on all pages except the login page.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Flag, 'status_bar', _('Header status bar'),
			_('Show live system stats (CPU, RAM, network, uptime) in the header. Disable to reduce resource usage on low-end devices.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.ListValue, 'font_size', _('Base font size'),
			_('Scales all text in the theme. Larger values improve readability on high-DPI displays.'));
		o.value('13', _('Small (13px)'));
		o.value('14', _('Normal (14px)'));
		o.value('16', _('Large (16px)'));
		o.value('18', _('Extra Large (18px)'));
		o.default = '14';

		/* ── Colors ── */
		s = m.section(form.NamedSection, 'global', 'global', _('Accent Colors'));
		s.anonymous = true;

		o = s.option(form.Value, 'primary', _('Primary color (light mode)'),
			_('Accent color used for active elements, links, and buttons in light mode.'));
		o.default = '#007AFF';
		o.placeholder = '#007AFF';
		o.datatype = 'string';
		o.validate = function(section_id, value) {
			return /^#[0-9A-Fa-f]{6}$/.test(value) ||
				_('Expecting a hex color value like #007AFF.');
		};
		o.renderWidget = function(section_id, option_index, cfgvalue) {
			var el = form.Value.prototype.renderWidget.apply(this, arguments);
			var input = el.querySelector('input');
			if (input) {
				input.type = 'color';
				input.style.height = '2.5rem';
				input.style.cursor = 'pointer';
			}
			return el;
		};

		o = s.option(form.Value, 'dark_primary', _('Primary color (dark mode)'),
			_('Accent color used for active elements, links, and buttons in dark mode.'));
		o.default = '#0A84FF';
		o.placeholder = '#0A84FF';
		o.datatype = 'string';
		o.validate = function(section_id, value) {
			return /^#[0-9A-Fa-f]{6}$/.test(value) ||
				_('Expecting a hex color value like #007AFF.');
		};
		o.renderWidget = function(section_id, option_index, cfgvalue) {
			var el = form.Value.prototype.renderWidget.apply(this, arguments);
			var input = el.querySelector('input');
			if (input) {
				input.type = 'color';
				input.style.height = '2.5rem';
				input.style.cursor = 'pointer';
			}
			return el;
		};

		/* ── Glass Effects (Light Mode) ── */
		s = m.section(form.NamedSection, 'global', 'global', _('Glass Effects — Light Mode'));
		s.anonymous = true;

		o = s.option(form.Value, 'blur', _('Blur intensity (px)'),
			_('Backdrop blur radius for glass panels. Higher values create a more frosted appearance.'));
		o.default = '20';
		o.placeholder = '20';
		o.datatype = 'range(0,50)';

		o = s.option(form.Value, 'transparency', _('Panel transparency'),
			_('Background opacity of glass panels (0 = fully transparent, 1 = fully opaque).'));
		o.default = '0.72';
		o.placeholder = '0.72';
		o.datatype = 'string';
		o.validate = function(section_id, value) {
			var v = parseFloat(value);
			return (!isNaN(v) && v >= 0 && v <= 1) ||
				_('Expecting a number between 0 and 1.');
		};

		/* ── Glass Effects (Dark Mode) ── */
		s = m.section(form.NamedSection, 'global', 'global', _('Glass Effects — Dark Mode'));
		s.anonymous = true;

		o = s.option(form.Value, 'blur_dark', _('Blur intensity (px)'),
			_('Backdrop blur radius for glass panels in dark mode.'));
		o.default = '25';
		o.placeholder = '25';
		o.datatype = 'range(0,50)';

		o = s.option(form.Value, 'transparency_dark', _('Panel transparency'),
			_('Background opacity of glass panels in dark mode (0 = fully transparent, 1 = fully opaque).'));
		o.default = '0.55';
		o.placeholder = '0.55';
		o.datatype = 'string';
		o.validate = function(section_id, value) {
			var v = parseFloat(value);
			return (!isNaN(v) && v >= 0 && v <= 1) ||
				_('Expecting a number between 0 and 1.');
		};

		/* ── Background ── */
		s = m.section(form.NamedSection, 'global', 'global', _('Background'));
		s.anonymous = true;

		o = s.option(form.DummyValue, '_bg_info', _('Current background'));
		o.rawhtml = true;
		o.cfgvalue = function () {
			if (hasBg) {
				return '<span style="color:var(--success-color-high)">' +
					_('Active') + ': ' + htmlEscape(bgName) + '</span>';
			}
			return '<span style="color:var(--text-color-medium)">' +
				_('No background set. Upload a file named "bg.jpg", "bg.png", "bg.webp", "bg.mp4" or "bg.webm" to /www/luci-static/glass/background/ via SCP. Other file names are ignored by the theme.') +
				'</span>';
		};

		return m.render();
	}
});
