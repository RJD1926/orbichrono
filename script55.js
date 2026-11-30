$(function () {
    'use strict';

    /* =========================================================================
       Configuration & Constants
       ========================================================================= */
    var RANGE_DEG = 270;
    var SECTIONS_DAY_NAME = 7;
    var SECTIONS_DAY = 31;
    var SECTIONS_MONTH = 12;
    var CHARS_DAY_NAME = 3;
    var CHARS_DAY = 2;
    var CHARS_MONTH = 3;

    var COLOR_DAY = '#FF2D55';
    var COLOR_MONTH = '#007AFF';
    var COLOR_DAY_NAME = '#4CD964';

    var MODES = ['analog', 'hybrid', 'pomodoro', 'stopwatch', 'timer'];
    var MODE_LABELS = {
        analog: 'ANALOG',
        hybrid: 'HYBRID',
        pomodoro: 'FOCUS',
        stopwatch: 'WATCH',
        timer: 'TIMER'
    };

    var THEMES = [
        { id: 'dark', label: 'DARK' },
        { id: 'oled', label: 'OLED' },
        { id: 'neon', label: 'NEON' },
        { id: 'light', label: 'LIGHT' }
    ];

    var TIMEZONES = [
        { id: 'local', label: 'LOCAL', tz: undefined },
        { id: 'utc', label: 'UTC', tz: 'UTC' },
        { id: 'est', label: 'EST', tz: 'America/New_York' },
        { id: 'gmt', label: 'GMT', tz: 'Europe/London' },
        { id: 'ist', label: 'IST', tz: 'Asia/Kolkata' },
        { id: 'jst', label: 'JST', tz: 'Asia/Tokyo' }
    ];

    var OUTER_RING_MODES = ['day', 'year', 'batt', 'off'];
    var OUTER_RING_LABELS = {
        day: 'DAY',
        year: 'YEAR',
        batt: 'BATT',
        off: 'RING'
    };

    var HABIT_CATS = ['STEPS', 'WATER', 'STUDY', 'GYM'];
    var DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

    var POMO_WORK_SEC = 25 * 60;
    var POMO_BREAK_SEC = 5 * 60;
    var POMO_CIRCUMFERENCE = 2 * Math.PI * 68;     // ~427.26
    var OUTER_CIRCUMFERENCE = 2 * Math.PI * 228;   // ~1432.57

    var STORAGE_KEYS = {
        mode: 'nlclock_mode_v1',
        theme: 'nlclock_theme_v1',
        tz: 'nlclock_tz_v1',
        sweep: 'nlclock_sweep_v1',
        outerRing: 'nlclock_outer_ring_v1',
        unit: 'nlclock_unit_v1',
        city: 'nlclock_city_v1',
        weather: 'nlclock_weather_v1',
        legacySteps: 'nlclock_steps_v1',
        habits: 'nlclock_habits_v1',
        notes: 'nlclock_notes_v1',
        alarm: 'nlclock_alarm_v1',
        timerDur: 'nlclock_timer_dur_v1'
    };

    /* =========================================================================
       Runtime State
       ========================================================================= */
    var state = {
        modeIndex: 0,
        themeIndex: 0,
        tzIndex: 0,
        outerRingIndex: 0,
        isSweep: false,
        soundOn: false,
        ambientOn: false,
        isZen: false,
        isAlarming: false,
        tempUnit: 'C',
        manualCity: null,
        weatherData: {
            tempC: 14,
            iconClass: 'fa-cloud',
            toneClass: '',
            condition: 'CLOUDY',
            source: 'DEFAULT',
            humidity: null,
            windKmh: null
        },
        batterySupported: false,
        batteryLevel: 1,
        lastDateKey: '',
        lastTickSec: -1,
        lastAlarmCheckHHMM: '',
        cumulativeSecDeg: null,
        rafId: null,
        tickIntervalId: null,
        audioCtx: null,
        ambientNodes: null,
        selectedNoteDate: '',
        pomo: {
            running: false,
            isBreak: false,
            remainingSec: POMO_WORK_SEC,
            lastTs: 0
        },
        stopwatch: {
            running: false,
            elapsedMs: 0,
            lastTs: 0
        },
        timer: {
            running: false,
            durationSec: 5 * 60,
            remainingSec: 5 * 60,
            lastTs: 0
        },
        alarm: {
            enabled: false,
            time: '07:00'
        },
        habits: {
            activeCat: 'STEPS',
            byCat: {}
        }
    };

    /* =========================================================================
       Safe Storage & Formatting Utilities
       ========================================================================= */
    function storageGet(key, fallback) {
        try {
            var raw = window.localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (err) {
            return fallback;
        }
    }

    function storageSet(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            // Ignore private-mode or quota errors
        }
    }

    function pad2(num) {
        return num < 10 ? '0' + num : String(num);
    }

    function setRotation($el, deg) {
        var value = 'rotate(' + deg + 'deg)';
        $el.css({
            '-webkit-transform': value,
            '-moz-transform': value,
            '-ms-transform': value,
            'transform': value
        });
    }

    function shiftDateKey(dateKey, deltaDays) {
        var parts = (dateKey || '').split('-');
        if (parts.length !== 3) {
            return dateKey;
        }
        var dt = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10) + deltaDays));
        return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    }

    /* =========================================================================
       Timezone-Aware Date & Time Resolution
       ========================================================================= */
    function getZonedParts() {
        var now = new Date();
        var tzObj = TIMEZONES[state.tzIndex] || TIMEZONES[0];
        var ms = now.getMilliseconds();

        if (!tzObj.tz || typeof Intl === 'undefined' || !Intl.DateTimeFormat) {
            var localWeekday = now.getDay();
            return {
                year: now.getFullYear(),
                month: now.getMonth() + 1,
                day: now.getDate(),
                dayName: localWeekday === 0 ? 7 : localWeekday,
                hours: now.getHours(),
                minutes: now.getMinutes(),
                seconds: now.getSeconds(),
                ms: ms,
                dateKey: now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()),
                tzLabel: tzObj.label
            };
        }

        try {
            var formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: tzObj.tz,
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                weekday: 'short',
                hour: 'numeric',
                minute: 'numeric',
                second: 'numeric',
                hour12: false
            });
            var parts = formatter.formatToParts(now);
            var map = {};
            for (var i = 0; i < parts.length; i++) {
                map[parts[i].type] = parts[i].value;
            }
            var weekdayMap = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
            var yr = parseInt(map.year, 10);
            var mo = parseInt(map.month, 10);
            var dy = parseInt(map.day, 10);
            var hr = parseInt(map.hour, 10) % 24;
            var mn = parseInt(map.minute, 10);
            var sc = parseInt(map.second, 10) % 60;
            var wd = weekdayMap[map.weekday] || 1;

            return {
                year: yr,
                month: mo,
                day: dy,
                dayName: wd,
                hours: hr,
                minutes: mn,
                seconds: sc,
                ms: ms,
                dateKey: yr + '-' + pad2(mo) + '-' + pad2(dy),
                tzLabel: tzObj.label
            };
        } catch (err) {
            var fallbackWd = now.getDay();
            return {
                year: now.getFullYear(),
                month: now.getMonth() + 1,
                day: now.getDate(),
                dayName: fallbackWd === 0 ? 7 : fallbackWd,
                hours: now.getHours(),
                minutes: now.getMinutes(),
                seconds: now.getSeconds(),
                ms: ms,
                dateKey: now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()),
                tzLabel: 'LOCAL'
            };
        }
    }

    function getISOWeekKey(parts) {
        var dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
        var dayNum = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
        var yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
        var weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
        return dt.getUTCFullYear() + '-W' + pad2(weekNo);
    }

    function getYearFraction(parts) {
        var isLeap = (parts.year % 4 === 0 && parts.year % 100 !== 0) || (parts.year % 400 === 0);
        var daysInYear = isLeap ? 366 : 365;
        var startUtc = Date.UTC(parts.year, 0, 1);
        var currUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
        var dayOfYear = Math.floor((currUtc - startUtc) / 86400000);
        var dayFrac = ((parts.hours * 3600) + (parts.minutes * 60) + parts.seconds) / 86400;
        return Math.max(0, Math.min(1, (dayOfYear + dayFrac) / daysInYear));
    }

    /* =========================================================================
       Responsive Concentric Scaling & 3D Tilt
       ========================================================================= */
    function updateResponsiveScale() {
        var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
        var vh = window.innerHeight || document.documentElement.clientHeight || 800;
        var hudEl = document.getElementById('hud-controls');
        var hudHeight = hudEl ? hudEl.offsetHeight : 44;

        var dialScale = 1;
        var sideScale = 1;
        var isLandscapePhone = vh <= 500 && vw > vh;

        if (isLandscapePhone) {
            var availWLand = Math.max(280, vw - 32);
            var availHLand = Math.max(220, vh - hudHeight - 28);
            var landScale = Math.min(1, availWLand / 890, availHLand / 468);
            dialScale = Math.max(0.35, landScale);
            sideScale = dialScale;
        } else if (vw >= 1100) {
            var availWDesk = vw - 64;
            var availHDesk = vh - hudHeight - 52;
            dialScale = Math.max(0.45, Math.min(1, availWDesk / 920, availHDesk / 468));
            sideScale = dialScale;
        } else {
            var availWMob = vw - 24;
            dialScale = Math.max(0.5, Math.min(1, availWMob / 468));
            if (vw < 320) {
                sideScale = Math.max(0.48, Math.min(dialScale, availWMob / 200));
            } else {
                sideScale = Math.max(0.5, Math.min(dialScale, (availWMob - 20) / 400));
            }

            var verticalBudget = vh - hudHeight - 54;
            var estH = (450 * dialScale) + (200 * sideScale) + 24;
            if (estH > verticalBudget && verticalBudget > 320) {
                var shrink = verticalBudget / estH;
                dialScale = Math.max(0.46, dialScale * shrink);
                sideScale = Math.max(0.46, sideScale * shrink);
            }
        }

        var rootStyle = document.documentElement.style;
        rootStyle.setProperty('--dial-scale', dialScale.toFixed(3));
        rootStyle.setProperty('--side-scale', sideScale.toFixed(3));
    }

    function initTiltEffect() {
        var supportsFine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!supportsFine || reducedMotion) {
            return;
        }

        var pending = false;
        var lastX = 0;
        var lastY = 0;
        var stage = document.getElementById('clock-stage');
        var rootStyle = document.documentElement.style;

        $('.dashboard').on('mousemove', function (e) {
            lastX = e.clientX;
            lastY = e.clientY;
            if (pending || !stage) {
                return;
            }
            pending = true;
            requestAnimationFrame(function () {
                pending = false;
                var rect = stage.getBoundingClientRect();
                var cx = rect.left + rect.width / 2;
                var cy = rect.top + rect.height / 2;
                var nx = Math.max(-1, Math.min(1, (lastX - cx) / Math.max(220, window.innerWidth * 0.35)));
                var ny = Math.max(-1, Math.min(1, (lastY - cy) / Math.max(220, window.innerHeight * 0.35)));
                rootStyle.setProperty('--tilt-x', (-ny * 4.2).toFixed(2) + 'deg');
                rootStyle.setProperty('--tilt-y', (nx * 4.2).toFixed(2) + 'deg');
            });
        });

        $('.dashboard').on('mouseleave', function () {
            rootStyle.setProperty('--tilt-x', '0deg');
            rootStyle.setProperty('--tilt-y', '0deg');
        });
    }

    /* =========================================================================
       Web Audio API (Tick, Chime, Alarm & Procedural Rain Soundscape)
       ========================================================================= */
    function ensureAudioContext() {
        if (state.audioCtx) {
            if (state.audioCtx.state === 'suspended' && typeof state.audioCtx.resume === 'function') {
                state.audioCtx.resume().catch(function () { /* ignore */ });
            }
            return state.audioCtx;
        }
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
            return null;
        }
        try {
            state.audioCtx = new AudioCtx();
            return state.audioCtx;
        } catch (err) {
            return null;
        }
    }

    function playTickSound() {
        if (!state.soundOn || !state.audioCtx || state.audioCtx.state !== 'running') {
            return;
        }
        try {
            var ctx = state.audioCtx;
            var now = ctx.currentTime;
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(1150, now);
            osc.frequency.exponentialRampToValueAtTime(280, now + 0.015);
            gain.gain.setValueAtTime(0.024, now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.02);
        } catch (err) {
            // Ignore audio scheduling errors
        }
    }

    function playNotesSequence(notes, stepSec) {
        var ctx = ensureAudioContext();
        if (!ctx || ctx.state === 'suspended') {
            return;
        }
        try {
            for (var i = 0; i < notes.length; i++) {
                var t = ctx.currentTime + i * stepSec;
                var osc = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(notes[i], t);
                gain.gain.setValueAtTime(0.06, t);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t);
                osc.stop(t + 0.36);
            }
        } catch (err) {
            // Ignore audio errors
        }
    }

    function startAmbientRain() {
        var ctx = ensureAudioContext();
        if (!ctx || state.ambientNodes) {
            return;
        }
        try {
            var bufferSize = Math.floor(ctx.sampleRate * 2.5);
            var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            var output = buffer.getChannelData(0);
            var lastOut = 0;
            for (var i = 0; i < bufferSize; i++) {
                var white = Math.random() * 2 - 1;
                output[i] = (lastOut + 0.02 * white) / 1.02;
                lastOut = output[i];
                output[i] *= 2.8;
            }

            var source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;

            var filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 640;

            var gain = ctx.createGain();
            gain.gain.value = 0.075;

            source.connect(filter);
            filter.connect(gain);
            gain.connect(ctx.destination);
            source.start(0);

            state.ambientNodes = { source: source, filter: filter, gain: gain };
        } catch (err) {
            state.ambientNodes = null;
        }
    }

    function stopAmbientRain() {
        if (!state.ambientNodes) {
            return;
        }
        try {
            state.ambientNodes.source.stop();
            state.ambientNodes.source.disconnect();
            state.ambientNodes.filter.disconnect();
            state.ambientNodes.gain.disconnect();
        } catch (err) {
            // Ignore cleanup errors
        }
        state.ambientNodes = null;
    }

    function toggleAmbient() {
        state.ambientOn = !state.ambientOn;
        if (state.ambientOn) {
            startAmbientRain();
        } else {
            stopAmbientRain();
        }
        $('#btn-ambient').toggleClass('is-active', state.ambientOn);
        $('#hud-ambient-label').text(state.ambientOn ? 'ON' : 'RAIN');
    }

    /* =========================================================================
       Notifications & Alarm Alerts
       ========================================================================= */
    function triggerAlert(title, body, melody) {
        state.isAlarming = true;
        $('#center-dial').addClass('is-alarming');
        playNotesSequence(melody || [659.25, 880, 659.25, 1046.5], 0.18);

        try {
            if (window.Notification && window.Notification.permission === 'granted') {
                new window.Notification(title, { body: body });
            }
        } catch (err) {
            // Ignore notification errors in restricted contexts
        }
    }

    function clearAlarmVisual() {
        if (!state.isAlarming) {
            return false;
        }
        state.isAlarming = false;
        $('#center-dial').removeClass('is-alarming');
        return true;
    }

    /* =========================================================================
       Calendar Rings, Outer Progress Ring & Midnight Rollover
       ========================================================================= */
    function rotateRing(input, sections, characters, ring, text, color) {
        var sectionWidth = RANGE_DEG / sections;
        var initialRotation = 135 - (sectionWidth / 2);
        var rotateAmount = initialRotation - sectionWidth * (input - 1);
        var start = (characters * (input - 1)) + (input - 1) + 1;

        setRotation($(ring), rotateAmount);

        var $text = $(text);
        $text.children('span').css({
            'color': '',
            'text-shadow': ''
        });
        for (var i = start; i < start + characters; i++) {
            $text.children('.char' + i).css({
                'color': color,
                'text-shadow': '0 0 10px ' + color
            });
        }
    }

    function syncCalendarRings(parts) {
        rotateRing(parts.day, SECTIONS_DAY, CHARS_DAY, '#r3', '.day-text', COLOR_DAY);
        rotateRing(parts.month, SECTIONS_MONTH, CHARS_MONTH, '#r2', '.month-text', COLOR_MONTH);
        rotateRing(parts.dayName, SECTIONS_DAY_NAME, CHARS_DAY_NAME, '#r1', '.day-name-text', COLOR_DAY_NAME);
        state.lastDateKey = parts.dateKey;
        updateTodayBarHighlight(parts.dayName);
        updateNoteIndicators();
    }

    function updateOuterProgressRing(parts) {
        var mode = OUTER_RING_MODES[state.outerRingIndex];
        var $svg = $('#outer-ring-svg');
        var $prog = $('#outer-ring-progress');
        var $cap = $('#outer-ring-caption');

        if (mode === 'off') {
            $svg.addClass('is-hidden');
            $cap.addClass('is-hidden');
            return;
        }

        $svg.removeClass('is-hidden');
        $cap.removeClass('is-hidden');
        $prog.removeClass('is-year is-batt');

        var ratio = 0;
        var label = 'DAY';

        if (mode === 'day') {
            ratio = ((parts.hours * 3600) + (parts.minutes * 60) + parts.seconds) / 86400;
            label = 'DAY';
        } else if (mode === 'year') {
            ratio = getYearFraction(parts);
            label = 'YEAR';
            $prog.addClass('is-year');
        } else if (mode === 'batt') {
            if (state.batterySupported) {
                ratio = state.batteryLevel;
                label = 'BATT';
                $prog.addClass('is-batt');
            } else {
                ratio = ((parts.hours * 3600) + (parts.minutes * 60) + parts.seconds) / 86400;
                label = 'DAY';
            }
        }

        ratio = Math.max(0, Math.min(1, ratio));
        var offset = OUTER_CIRCUMFERENCE * (1 - ratio);
        $prog.css('stroke-dashoffset', offset.toFixed(2));
        $cap.text(label + ' ' + Math.round(ratio * 100) + '%');
    }

    function initBatteryMonitor() {
        try {
            if (navigator && typeof navigator.getBattery === 'function') {
                navigator.getBattery().then(function (battery) {
                    if (!battery) {
                        return;
                    }
                    state.batterySupported = true;
                    state.batteryLevel = typeof battery.level === 'number' ? battery.level : 1;
                    battery.addEventListener('levelchange', function () {
                        state.batteryLevel = typeof battery.level === 'number' ? battery.level : 1;
                        updateOuterProgressRing(getZonedParts());
                    });
                    updateOuterProgressRing(getZonedParts());
                }).catch(function () {
                    // Fallback quietly to DAY progress
                });
            }
        } catch (err) {
            // Ignore unsupported Battery API errors
        }
    }

    /* =========================================================================
       Clock Hands & Interactive Center Modes
       ========================================================================= */
    function renderAlarmChip() {
        var $chip = $('#dial-alarm-chip');
        if (state.alarm.enabled && state.alarm.time) {
            $('#dial-alarm-text').text(state.alarm.time);
            $chip.removeAttr('hidden');
        } else {
            $chip.attr('hidden', 'hidden');
        }
    }

    function renderCenterOverlay(parts) {
        var mode = MODES[state.modeIndex];
        var $dial = $('#center-dial');
        var $readout = $('#dial-readout');
        var $sub = $('#dial-sub');
        var $badge = $('#dial-mode-badge');
        var $playIcon = $('#dial-play-btn i');
        var $progress = $('#pomo-progress');

        var isTimerActive = state.pomo.running || state.stopwatch.running || state.timer.running;
        $dial.removeClass('mode-analog mode-hybrid mode-pomodoro mode-stopwatch mode-timer is-dim-hands');
        $dial.addClass('mode-' + mode).toggleClass('is-running', isTimerActive);
        $badge.text(MODE_LABELS[mode]);
        $('#hud-mode-label').text(MODE_LABELS[mode]);
        renderAlarmChip();

        if (mode === 'analog') {
            $readout.text('');
            $sub.text('');
        } else if (mode === 'hybrid') {
            var hr12 = parts.hours % 12 || 12;
            var ampm = parts.hours >= 12 ? 'PM' : 'AM';
            $readout.text(pad2(hr12) + ':' + pad2(parts.minutes) + ':' + pad2(parts.seconds));
            $sub.text(ampm + ' · ' + parts.tzLabel);
        } else if (mode === 'pomodoro') {
            $dial.addClass('is-dim-hands');
            var remPomo = Math.max(0, Math.ceil(state.pomo.remainingSec));
            $readout.text(pad2(Math.floor(remPomo / 60)) + ':' + pad2(remPomo % 60));
            $sub.text(state.pomo.isBreak ? 'BREAK' : 'FOCUS');

            var totalPomo = state.pomo.isBreak ? POMO_BREAK_SEC : POMO_WORK_SEC;
            var ratioPomo = Math.max(0, Math.min(1, 1 - (state.pomo.remainingSec / totalPomo)));
            $progress.css('stroke-dashoffset', (POMO_CIRCUMFERENCE * ratioPomo).toFixed(2));
            $progress.removeClass('is-timer').toggleClass('is-break', state.pomo.isBreak);

            $playIcon.attr('class', state.pomo.running ? 'fa fa-pause' : 'fa fa-play');
        } else if (mode === 'stopwatch') {
            $dial.addClass('is-dim-hands');
            var totalTenths = Math.floor(state.stopwatch.elapsedMs / 100);
            var tenths = totalTenths % 10;
            var totalSec = Math.floor(totalTenths / 10);
            $readout.text(pad2(Math.floor(totalSec / 60) % 100) + ':' + pad2(totalSec % 60) + '.' + tenths);
            $sub.text(state.stopwatch.running ? 'RUNNING' : 'STOPWATCH');
            $playIcon.attr('class', state.stopwatch.running ? 'fa fa-pause' : 'fa fa-play');
        } else if (mode === 'timer') {
            $dial.addClass('is-dim-hands');
            var remTimer = Math.max(0, Math.ceil(state.timer.remainingSec));
            $readout.text(pad2(Math.floor(remTimer / 60)) + ':' + pad2(remTimer % 60));
            $sub.text(state.timer.running ? 'COUNTDOWN' : (state.alarm.enabled ? 'ALM ' + state.alarm.time : 'TAP SLIDERS'));

            var totalTimer = Math.max(1, state.timer.durationSec);
            var ratioTimer = Math.max(0, Math.min(1, 1 - (state.timer.remainingSec / totalTimer)));
            $progress.css('stroke-dashoffset', (POMO_CIRCUMFERENCE * ratioTimer).toFixed(2));
            $progress.removeClass('is-break').addClass('is-timer');

            $playIcon.attr('class', state.timer.running ? 'fa fa-pause' : 'fa fa-play');
        }
    }

    function updateClockHandsAndTimers(nowPerf) {
        var parts = getZonedParts();
        var $sec = $('#seconds');
        var $min = $('#minutes');
        var $hr = $('#hours');

        // Auto midnight rollover or timezone change sync
        if (state.lastDateKey && parts.dateKey !== state.lastDateKey) {
            syncCalendarRings(parts);
            loadBars(parts);
        }

        // Daily alarm check on minute transition
        var currHHMM = pad2(parts.hours) + ':' + pad2(parts.minutes);
        if (state.lastAlarmCheckHHMM && currHHMM !== state.lastAlarmCheckHHMM) {
            if (state.alarm.enabled && currHHMM === state.alarm.time) {
                triggerAlert('ClockDial Alarm', 'Alarm triggered for ' + currHHMM, [784, 987.77, 1174.66, 987.77]);
            }
        }
        state.lastAlarmCheckHHMM = currHHMM;

        // Pomodoro countdown
        if (state.pomo.running && state.pomo.lastTs) {
            var dtPomo = (nowPerf - state.pomo.lastTs) / 1000;
            state.pomo.lastTs = nowPerf;
            state.pomo.remainingSec -= dtPomo;
            if (state.pomo.remainingSec <= 0) {
                state.pomo.running = false;
                var wasBreak = state.pomo.isBreak;
                state.pomo.isBreak = !wasBreak;
                state.pomo.remainingSec = state.pomo.isBreak ? POMO_BREAK_SEC : POMO_WORK_SEC;
                triggerAlert('Focus Timer', wasBreak ? 'Break finished. Back to focus!' : 'Focus session complete!', [659.25, 880]);
            }
        } else if (state.pomo.running) {
            state.pomo.lastTs = nowPerf;
        }

        // Custom timer countdown
        if (state.timer.running && state.timer.lastTs) {
            var dtTimer = (nowPerf - state.timer.lastTs) / 1000;
            state.timer.lastTs = nowPerf;
            state.timer.remainingSec -= dtTimer;
            if (state.timer.remainingSec <= 0) {
                state.timer.running = false;
                state.timer.remainingSec = 0;
                triggerAlert('Countdown Done', 'Your countdown timer has finished!', [698.46, 880, 1046.5]);
            }
        } else if (state.timer.running) {
            state.timer.lastTs = nowPerf;
        }

        // Stopwatch elapsed
        if (state.stopwatch.running && state.stopwatch.lastTs) {
            state.stopwatch.elapsedMs += (nowPerf - state.stopwatch.lastTs);
            state.stopwatch.lastTs = nowPerf;
        } else if (state.stopwatch.running) {
            state.stopwatch.lastTs = nowPerf;
        }

        // Compute clock hand angles
        if (state.isSweep) {
            $sec.removeClass('tick-ease');
            var smoothSeconds = parts.seconds + (parts.ms / 1000);
            var smoothMinutes = parts.minutes + (smoothSeconds / 60);
            var smoothHours = (parts.hours % 12) + (smoothMinutes / 60);
            setRotation($sec, smoothSeconds * 6);
            setRotation($min, smoothMinutes * 6);
            setRotation($hr, smoothHours * 30);
            state.cumulativeSecDeg = parts.seconds * 6;
        } else {
            if (state.cumulativeSecDeg === null) {
                state.cumulativeSecDeg = parts.seconds * 6;
                $sec.removeClass('tick-ease');
            } else {
                $sec.addClass('tick-ease');
                var targetMod = parts.seconds * 6;
                var currMod = ((state.cumulativeSecDeg % 360) + 360) % 360;
                var delta = (targetMod - currMod + 360) % 360;
                if (delta > 0) {
                    state.cumulativeSecDeg += delta;
                }
            }
            setRotation($sec, state.cumulativeSecDeg);
            setRotation($min, parts.minutes * 6);
            setRotation($hr, ((parts.hours % 12) * 30) + (parts.minutes / 2));
        }

        // Sound tick once per second boundary
        if (parts.seconds !== state.lastTickSec) {
            if (state.lastTickSec !== -1) {
                playTickSound();
            }
            state.lastTickSec = parts.seconds;
            updateOuterProgressRing(parts);
        }

        renderCenterOverlay(parts);
    }

    function startClockLoop() {
        if (state.rafId) {
            cancelAnimationFrame(state.rafId);
            state.rafId = null;
        }
        if (state.tickIntervalId) {
            clearInterval(state.tickIntervalId);
            state.tickIntervalId = null;
        }

        var needsRaf = state.isSweep || state.pomo.running || state.stopwatch.running || state.timer.running;

        function frameLoop(ts) {
            updateClockHandsAndTimers(ts);
            if (state.isSweep || state.pomo.running || state.stopwatch.running || state.timer.running) {
                state.rafId = requestAnimationFrame(frameLoop);
            } else {
                state.rafId = null;
            }
        }

        updateClockHandsAndTimers(performance.now());

        if (needsRaf) {
            state.rafId = requestAnimationFrame(frameLoop);
        }

        state.tickIntervalId = setInterval(function () {
            if (!state.rafId) {
                updateClockHandsAndTimers(performance.now());
            }
        }, 250);
    }

    function cycleDialMode() {
        state.modeIndex = (state.modeIndex + 1) % MODES.length;
        storageSet(STORAGE_KEYS.mode, MODES[state.modeIndex]);
        var overlayEl = document.getElementById('center-overlay');
        if (overlayEl) {
            overlayEl.classList.remove('is-mode-flash');
            void overlayEl.offsetWidth;
            overlayEl.classList.add('is-mode-flash');
        }
        startClockLoop();
    }

    /* =========================================================================
       Dynamic Time-of-Day Greeting
       ========================================================================= */
    function setupGreetingArc() {
        var hr = new Date().getHours();
        var greeting = 'NIGHT';
        if (hr >= 5 && hr < 12) {
            greeting = 'MORNING';
        } else if (hr >= 12 && hr < 17) {
            greeting = 'NOON';
        } else if (hr >= 17 && hr < 21) {
            greeting = 'EVENING';
        }

        var $preview = $('.center-preview');
        $preview.text(greeting);
        $preview.lettering();

        var $spans = $preview.children('span');
        var count = $spans.length;
        var step = count > 5 ? 16 : 20;
        $spans.each(function (idx) {
            var angle = (idx - (count - 1) / 2) * step;
            setRotation($(this), angle);
        });
    }

    /* =========================================================================
       Live Weather Widget & City Geocoding Search (#weather)
       ========================================================================= */
    function mapWeatherCode(code, isDay) {
        if (code === 0) {
            return isDay
                ? { iconClass: 'fa-sun-o', toneClass: 'is-sun', condition: 'CLEAR' }
                : { iconClass: 'fa-moon-o', toneClass: 'is-night', condition: 'CLEAR NIGHT' };
        }
        if (code === 1 || code === 2) {
            return { iconClass: 'fa-cloud', toneClass: '', condition: 'PARTLY CLOUDY' };
        }
        if (code === 3 || code === 45 || code === 48) {
            return { iconClass: 'fa-cloud', toneClass: '', condition: code >= 45 ? 'FOGGY' : 'CLOUDY' };
        }
        if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
            return { iconClass: 'fa-umbrella', toneClass: 'is-rain', condition: 'RAIN' };
        }
        if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) {
            return { iconClass: 'fa-asterisk', toneClass: '', condition: 'SNOW' };
        }
        if (code >= 95) {
            return { iconClass: 'fa-bolt', toneClass: 'is-storm', condition: 'STORM' };
        }
        return { iconClass: 'fa-cloud', toneClass: '', condition: 'CLOUDY' };
    }

    function renderWeather() {
        var data = state.weatherData;
        var tempVal = state.tempUnit === 'F'
            ? Math.round((data.tempC * 9) / 5 + 32)
            : Math.round(data.tempC);

        $('#weather-icon')
            .attr('class', 'fa ' + data.iconClass + (data.toneClass ? ' ' + data.toneClass : ''));
        $('#weather-temp').html(tempVal + '&#176;' + state.tempUnit);
        $('#weather-condition').text(data.condition);

        if (data.humidity !== null && data.windKmh !== null) {
            $('#weather-meta').text(data.source + ' · H:' + data.humidity + '% · ' + data.windKmh + 'KM/H');
        } else {
            $('#weather-meta').text(data.source + ' · TAP °C/°F');
        }
    }

    function fetchWeatherForCoords(lat, lon, locationLabel) {
        if (typeof window.fetch !== 'function') {
            return;
        }
        var url = 'https://api.open-meteo.com/v1/forecast?latitude=' +
            encodeURIComponent(Number(lat).toFixed(4)) +
            '&longitude=' + encodeURIComponent(Number(lon).toFixed(4)) +
            '&current=temperature_2m,weather_code,is_day,relative_humidity_2m,wind_speed_10m&timezone=auto';

        window.fetch(url)
            .then(function (res) {
                if (!res.ok) {
                    throw new Error('Weather status ' + res.status);
                }
                return res.json();
            })
            .then(function (json) {
                if (!json || !json.current) {
                    return;
                }
                var mapped = mapWeatherCode(json.current.weather_code, json.current.is_day === 1);
                var hum = typeof json.current.relative_humidity_2m === 'number'
                    ? Math.round(json.current.relative_humidity_2m)
                    : null;
                var wind = typeof json.current.wind_speed_10m === 'number'
                    ? Math.round(json.current.wind_speed_10m)
                    : null;

                state.weatherData = {
                    tempC: Math.round(json.current.temperature_2m),
                    iconClass: mapped.iconClass,
                    toneClass: mapped.toneClass,
                    condition: mapped.condition,
                    source: (locationLabel || 'LIVE').toUpperCase(),
                    humidity: hum,
                    windKmh: wind
                };
                storageSet(STORAGE_KEYS.weather, {
                    ts: Date.now(),
                    key: locationLabel ? 'city:' + locationLabel : 'gps',
                    data: state.weatherData
                });
                renderWeather();
            })
            .catch(function () {
                // Keep cached or default fallback silently
            });
    }

    function fetchGeolocationWeather() {
        if (navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function') {
            try {
                navigator.geolocation.getCurrentPosition(
                    function (pos) {
                        fetchWeatherForCoords(pos.coords.latitude, pos.coords.longitude, 'LIVE');
                    },
                    function () {
                        // Geolocation declined or unavailable; keep default/cached quietly
                    },
                    { timeout: 5000, maximumAge: 600000 }
                );
            } catch (err) {
                // Ignore geolocation errors
            }
        }
    }

    function initWeather() {
        var savedUnit = storageGet(STORAGE_KEYS.unit, 'C');
        state.tempUnit = savedUnit === 'F' ? 'F' : 'C';

        var savedCity = storageGet(STORAGE_KEYS.city, null);
        if (savedCity && typeof savedCity.lat === 'number' && typeof savedCity.lon === 'number') {
            state.manualCity = savedCity;
        }

        var expectedKey = state.manualCity ? 'city:' + state.manualCity.name : 'gps';
        var cached = storageGet(STORAGE_KEYS.weather, null);
        if (cached && cached.data && cached.key === expectedKey && (Date.now() - cached.ts) < 30 * 60 * 1000) {
            state.weatherData = cached.data;
            renderWeather();
            return;
        }

        renderWeather();
        if (state.manualCity) {
            fetchWeatherForCoords(state.manualCity.lat, state.manualCity.lon, state.manualCity.name);
        } else {
            fetchGeolocationWeather();
        }
    }

    function toggleTempUnit() {
        state.tempUnit = state.tempUnit === 'C' ? 'F' : 'C';
        storageSet(STORAGE_KEYS.unit, state.tempUnit);
        renderWeather();
    }

    function searchCities(query) {
        var $results = $('#city-results');
        var $feedback = $('#city-feedback');
        if (!query || query.trim().length < 2) {
            $feedback.text('Enter 2+ letters');
            return;
        }
        if (typeof window.fetch !== 'function') {
            $feedback.text('Search unavailable');
            return;
        }

        $feedback.text('Searching...');
        $results.empty();

        var url = 'https://geocoding-api.open-meteo.com/v1/search?name=' +
            encodeURIComponent(query.trim()) + '&count=4&language=en&format=json';

        window.fetch(url)
            .then(function (res) {
                if (!res.ok) {
                    throw new Error('Geocoding failed');
                }
                return res.json();
            })
            .then(function (json) {
                var items = (json && Array.isArray(json.results)) ? json.results : [];
                if (!items.length) {
                    $feedback.text('No cities found');
                    return;
                }
                $feedback.text('Select a city');
                for (var i = 0; i < items.length; i++) {
                    (function (item) {
                        var label = item.name + (item.admin1 ? ', ' + item.admin1 : '') + (item.country_code ? ' (' + item.country_code + ')' : '');
                        var $btn = $('<button type="button" class="city-result-item"></button>').text(label);
                        $btn.on('click', function () {
                            state.manualCity = {
                                name: item.name,
                                lat: item.latitude,
                                lon: item.longitude
                            };
                            storageSet(STORAGE_KEYS.city, state.manualCity);
                            fetchWeatherForCoords(item.latitude, item.longitude, item.name);
                            closeAllPopovers();
                        });
                        $results.append($btn);
                    })(items[i]);
                }
            })
            .catch(function () {
                $feedback.text('Offline / unreachable');
            });
    }

    /* =========================================================================
       Persistent Weekly Habit Tracker & Streak Counter (#steps)
       ========================================================================= */
    function percentToBarHeight(pct) {
        if (pct <= 0) {
            return 4;
        }
        return Math.round(6 + (Math.min(100, pct) / 100) * 84);
    }

    function ensureCategoryBucket(cat, parts) {
        var weekKey = getISOWeekKey(parts);
        var bucket = state.habits.byCat[cat];

        if (!bucket || bucket.weekKey !== weekKey || !Array.isArray(bucket.values) || bucket.values.length !== 7) {
            var prevLog = (bucket && bucket.log && typeof bucket.log === 'object') ? bucket.log : {};
            var starter = [65, 80, 55, 75, 70, 85, 50];
            var initValues = [0, 0, 0, 0, 0, 0, 0];
            for (var i = 0; i < parts.dayName; i++) {
                initValues[i] = i === parts.dayName - 1 ? 40 : starter[i];
                var dKey = shiftDateKey(parts.dateKey, i - (parts.dayName - 1));
                if (typeof prevLog[dKey] !== 'number') {
                    prevLog[dKey] = initValues[i];
                } else {
                    initValues[i] = prevLog[dKey];
                }
            }
            bucket = {
                weekKey: weekKey,
                values: initValues,
                log: prevLog
            };
            state.habits.byCat[cat] = bucket;
        } else if (!bucket.log || typeof bucket.log !== 'object') {
            bucket.log = {};
        }

        return bucket;
    }

    function computeStreak(bucket, parts) {
        var log = bucket.log || {};
        var todayVal = bucket.values[parts.dayName - 1] || 0;
        var cursorKey = todayVal > 0 ? parts.dateKey : shiftDateKey(parts.dateKey, -1);
        var streak = 0;

        for (var i = 0; i < 365; i++) {
            if ((log[cursorKey] || 0) > 0) {
                streak += 1;
                cursorKey = shiftDateKey(cursorKey, -1);
            } else {
                break;
            }
        }
        return streak;
    }

    function updateTodayBarHighlight(dayName) {
        $('#steps .bar').each(function () {
            var d = parseInt($(this).attr('data-day'), 10);
            $(this).toggleClass('is-today', d === dayName);
        });
    }

    function renderBars(activeDayIdx, parts) {
        var p = parts || getZonedParts();
        var cat = state.habits.activeCat;
        var bucket = ensureCategoryBucket(cat, p);

        $('#steps-cat-label').text(cat);
        for (var i = 1; i <= 7; i++) {
            var pct = bucket.values[i - 1] || 0;
            $('#x' + i).css('height', percentToBarHeight(pct) + 'px');
            $('#steps .bar[data-day="' + i + '"]').attr('aria-label', cat + ' ' + DAY_LABELS[i - 1] + ' ' + pct + ' percent');
        }
        if (activeDayIdx >= 1 && activeDayIdx <= 7) {
            $('#steps-status').text(DAY_LABELS[activeDayIdx - 1] + ' ' + bucket.values[activeDayIdx - 1] + '%');
        }
        var streak = computeStreak(bucket, p);
        $('#steps-streak-val').text(streak + 'D');
        $('#steps-streak').toggleClass('is-hot', streak > 0);
    }

    function loadBars(parts) {
        var saved = storageGet(STORAGE_KEYS.habits, null);
        if (saved && saved.byCat && typeof saved.byCat === 'object') {
            state.habits = {
                activeCat: HABIT_CATS.indexOf(saved.activeCat) !== -1 ? saved.activeCat : 'STEPS',
                byCat: saved.byCat
            };
        } else {
            // Migrate legacy single-category steps state if present
            var legacy = storageGet(STORAGE_KEYS.legacySteps, null);
            state.habits = { activeCat: 'STEPS', byCat: {} };
            if (legacy && legacy.weekKey === getISOWeekKey(parts) && Array.isArray(legacy.values) && legacy.values.length === 7) {
                var logMap = {};
                for (var i = 0; i < 7; i++) {
                    logMap[shiftDateKey(parts.dateKey, i - (parts.dayName - 1))] = legacy.values[i];
                }
                state.habits.byCat.STEPS = {
                    weekKey: legacy.weekKey,
                    values: legacy.values,
                    log: logMap
                };
            }
        }

        ensureCategoryBucket(state.habits.activeCat, parts);
        storageSet(STORAGE_KEYS.habits, state.habits);
        updateTodayBarHighlight(parts.dayName);
        renderBars(parts.dayName, parts);
    }

    /* =========================================================================
       Theme, Sound, Timezone, Outer Ring & Zen Controls
       ========================================================================= */
    function applyTheme(index) {
        state.themeIndex = (index + THEMES.length) % THEMES.length;
        var theme = THEMES[state.themeIndex];
        document.documentElement.setAttribute('data-theme', theme.id);
        $('#hud-theme-label').text(theme.label);
        storageSet(STORAGE_KEYS.theme, theme.id);
    }

    function applyTimezone(index) {
        state.tzIndex = (index + TIMEZONES.length) % TIMEZONES.length;
        var tz = TIMEZONES[state.tzIndex];
        $('#hud-tz-label').text(tz.label);
        storageSet(STORAGE_KEYS.tz, tz.id);
        state.cumulativeSecDeg = null;
        state.lastAlarmCheckHHMM = '';

        var parts = getZonedParts();
        syncCalendarRings(parts);
        updateOuterProgressRing(parts);
        updateClockHandsAndTimers(performance.now());
    }

    function applyOuterRingMode(index) {
        state.outerRingIndex = (index + OUTER_RING_MODES.length) % OUTER_RING_MODES.length;
        var mode = OUTER_RING_MODES[state.outerRingIndex];
        $('#hud-outer-label').text(OUTER_RING_LABELS[mode]);
        $('#btn-outer-ring').toggleClass('is-active', mode !== 'off');
        storageSet(STORAGE_KEYS.outerRing, mode);
        updateOuterProgressRing(getZonedParts());
    }

    function applySweepMode(isSweep) {
        state.isSweep = !!isSweep;
        $('#hud-sweep-label').text(state.isSweep ? 'SWEEP' : 'TICK');
        $('#btn-sweep').toggleClass('is-active', state.isSweep);
        storageSet(STORAGE_KEYS.sweep, state.isSweep);
        state.cumulativeSecDeg = null;
        startClockLoop();
    }

    function toggleSound() {
        ensureAudioContext();
        state.soundOn = !state.soundOn;
        $('#hud-sound-icon').attr('class', state.soundOn ? 'fa fa-volume-up' : 'fa fa-volume-off');
        $('#hud-sound-label').text(state.soundOn ? 'SOUND' : 'MUTE');
        $('#btn-sound').toggleClass('is-active', state.soundOn);
        if (state.soundOn) {
            playTickSound();
        }
    }

    function toggleZenMode() {
        state.isZen = !state.isZen;
        $('body').toggleClass('zen-mode', state.isZen);
        $('#hud-zen-icon').attr('class', state.isZen ? 'fa fa-compress' : 'fa fa-expand');
        $('#btn-zen').toggleClass('is-active', state.isZen);

        if (state.isZen) {
            var docEl = document.documentElement;
            if (docEl.requestFullscreen && !document.fullscreenElement) {
                docEl.requestFullscreen().catch(function () { /* CSS zen-mode still active */ });
            }
        } else if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(function () { /* ignore */ });
        }
    }

    /* =========================================================================
       Shared Popovers & Multi-Date Reminder Notes
       ========================================================================= */
    function closeAllPopovers(exceptId) {
        var ids = ['note-popover', 'city-popover', 'timer-popover'];
        for (var i = 0; i < ids.length; i++) {
            if (ids[i] !== exceptId) {
                $('#' + ids[i]).attr('hidden', 'hidden');
            }
        }
    }

    function getSavedNotesMap() {
        var map = storageGet(STORAGE_KEYS.notes, {});
        return map && typeof map === 'object' ? map : {};
    }

    function countSavedNotes(notes) {
        var count = 0;
        for (var key in notes) {
            if (Object.prototype.hasOwnProperty.call(notes, key) && (notes[key] || '').trim()) {
                count += 1;
            }
        }
        return count;
    }

    function updateNoteIndicators() {
        var parts = getZonedParts();
        var notes = getSavedNotesMap();
        var hasTodayNote = !!(notes[parts.dateKey] && notes[parts.dateKey].trim());
        $('#hud-note-dot').toggleClass('has-note', hasTodayNote);
        $('#dial-note-dot').toggleClass('has-note', hasTodayNote);
        $('#note-count-badge').text(countSavedNotes(notes) + ' SAVED');
    }

    function loadNoteForDate(dateKey) {
        var notes = getSavedNotesMap();
        state.selectedNoteDate = dateKey;
        $('#note-date-picker').val(dateKey);
        $('#note-input').val(notes[dateKey] || '');
        $('#note-feedback').text('');
        $('#note-count-badge').text(countSavedNotes(notes) + ' SAVED');
    }

    function openNotePopover() {
        closeAllPopovers('note-popover');
        var parts = getZonedParts();
        loadNoteForDate(state.selectedNoteDate || parts.dateKey);
        $('#note-popover').removeAttr('hidden');
        setTimeout(function () {
            $('#note-input').focus();
        }, 20);
    }

    function openCityPopover() {
        closeAllPopovers('city-popover');
        $('#city-results').empty();
        $('#city-feedback').text(state.manualCity ? 'Current: ' + state.manualCity.name : 'Using GPS / Default');
        $('#city-popover').removeAttr('hidden');
        setTimeout(function () {
            $('#city-input').focus();
        }, 20);
    }

    function openTimerPopover() {
        closeAllPopovers('timer-popover');
        $('#alarm-time-input').val(state.alarm.time || '07:00');
        $('#timer-feedback').text(state.alarm.enabled ? 'Alarm: ' + state.alarm.time : 'Alarm off');
        $('#timer-popover').removeAttr('hidden');
    }

    /* =========================================================================
       PWA Registration (HTTP/HTTPS Only — Silent on file://)
       ========================================================================= */
    function initPWA() {
        var proto = window.location ? window.location.protocol : '';
        if (proto !== 'http:' && proto !== 'https:') {
            return;
        }
        try {
            if (!document.querySelector('link[rel="manifest"]')) {
                var link = document.createElement('link');
                link.rel = 'manifest';
                link.href = 'manifest.json';
                document.head.appendChild(link);
            }
            if (navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function') {
                navigator.serviceWorker.register('./sw.js').catch(function () {
                    // Ignore registration errors on unsupported environments
                });
            }
        } catch (err) {
            // Ignore PWA setup errors
        }
    }

    /* =========================================================================
       Event Bindings
       ========================================================================= */
    function bindEvents() {
        // Center dial click -> dismiss alarm if ringing, else cycle modes
        $('#center-dial').on('click', function () {
            ensureAudioContext();
            if (clearAlarmVisual()) {
                return;
            }
            cycleDialMode();
        });

        $('#center-dial').on('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                ensureAudioContext();
                if (!clearAlarmVisual()) {
                    cycleDialMode();
                }
            }
        });

        // Pomodoro, Stopwatch & Timer Play/Pause/Reset/Config
        $('#dial-play-btn').on('click', function (e) {
            e.stopPropagation();
            ensureAudioContext();
            clearAlarmVisual();
            var mode = MODES[state.modeIndex];
            if (mode === 'pomodoro') {
                state.pomo.running = !state.pomo.running;
                state.pomo.lastTs = performance.now();
            } else if (mode === 'stopwatch') {
                state.stopwatch.running = !state.stopwatch.running;
                state.stopwatch.lastTs = performance.now();
            } else if (mode === 'timer') {
                if (state.timer.remainingSec <= 0) {
                    state.timer.remainingSec = state.timer.durationSec;
                }
                state.timer.running = !state.timer.running;
                state.timer.lastTs = performance.now();
            }
            startClockLoop();
        });

        $('#dial-reset-btn').on('click', function (e) {
            e.stopPropagation();
            clearAlarmVisual();
            var mode = MODES[state.modeIndex];
            if (mode === 'pomodoro') {
                state.pomo.running = false;
                state.pomo.isBreak = false;
                state.pomo.remainingSec = POMO_WORK_SEC;
            } else if (mode === 'stopwatch') {
                state.stopwatch.running = false;
                state.stopwatch.elapsedMs = 0;
            } else if (mode === 'timer') {
                state.timer.running = false;
                state.timer.remainingSec = state.timer.durationSec;
            }
            startClockLoop();
        });

        $('#dial-config-btn').on('click', function (e) {
            e.stopPropagation();
            if ($('#timer-popover').is('[hidden]')) {
                openTimerPopover();
            } else {
                closeAllPopovers();
            }
        });

        // Weather unit toggle & city search trigger
        $('#weather').on('click', toggleTempUnit);
        $('#weather').on('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleTempUnit();
            }
        });

        $('#weather-city-btn').on('click', function (e) {
            e.stopPropagation();
            if ($('#city-popover').is('[hidden]')) {
                openCityPopover();
            } else {
                closeAllPopovers();
            }
        });

        $('#city-close-btn').on('click', function () {
            closeAllPopovers();
        });

        $('#city-search-form').on('submit', function (e) {
            e.preventDefault();
            searchCities($('#city-input').val());
        });

        $('#city-gps-btn').on('click', function () {
            state.manualCity = null;
            try {
                window.localStorage.removeItem(STORAGE_KEYS.city);
                window.localStorage.removeItem(STORAGE_KEYS.weather);
            } catch (err) {
                // Ignore
            }
            state.weatherData.source = 'GPS';
            renderWeather();
            fetchGeolocationWeather();
            closeAllPopovers();
        });

        // Weekly bars, category switcher & streak
        $('#steps-cat-btn').on('click', function (e) {
            e.stopPropagation();
            var idx = HABIT_CATS.indexOf(state.habits.activeCat);
            state.habits.activeCat = HABIT_CATS[(idx + 1) % HABIT_CATS.length];
            var parts = getZonedParts();
            ensureCategoryBucket(state.habits.activeCat, parts);
            storageSet(STORAGE_KEYS.habits, state.habits);
            renderBars(parts.dayName, parts);
        });

        $('#steps .bar').on('click', function () {
            var dayIdx = parseInt($(this).attr('data-day'), 10);
            var parts = getZonedParts();
            var bucket = ensureCategoryBucket(state.habits.activeCat, parts);
            var curr = bucket.values[dayIdx - 1] || 0;
            var next = curr >= 100 ? 0 : curr + 10;
            bucket.values[dayIdx - 1] = next;
            bucket.log[shiftDateKey(parts.dateKey, dayIdx - parts.dayName)] = next;
            storageSet(STORAGE_KEYS.habits, state.habits);
            renderBars(dayIdx, parts);

            var barEl = document.getElementById('x' + dayIdx);
            if (barEl) {
                barEl.classList.remove('is-bumped');
                void barEl.offsetWidth;
                barEl.classList.add('is-bumped');
            }
        });

        $('#steps .bar').on('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                $(this).trigger('click');
            }
        });

        $('#steps .bar').on('mouseenter focus', function () {
            var dayIdx = parseInt($(this).attr('data-day'), 10);
            var parts = getZonedParts();
            var bucket = ensureCategoryBucket(state.habits.activeCat, parts);
            $('#steps-status').text(DAY_LABELS[dayIdx - 1] + ' ' + bucket.values[dayIdx - 1] + '%');
        });

        $('#steps-reset-btn').on('click', function (e) {
            e.stopPropagation();
            var parts = getZonedParts();
            var bucket = ensureCategoryBucket(state.habits.activeCat, parts);
            bucket.values = [0, 0, 0, 0, 0, 0, 0];
            for (var i = 0; i < 7; i++) {
                bucket.log[shiftDateKey(parts.dateKey, i - (parts.dayName - 1))] = 0;
            }
            storageSet(STORAGE_KEYS.habits, state.habits);
            renderBars(parts.dayName, parts);
            $('#steps-status').text('RESET');
        });

        // HUD buttons
        $('#btn-mode').on('click', function () {
            ensureAudioContext();
            cycleDialMode();
        });
        $('#btn-tz').on('click', function () {
            applyTimezone(state.tzIndex + 1);
        });
        $('#btn-outer-ring').on('click', function () {
            applyOuterRingMode(state.outerRingIndex + 1);
        });
        $('#btn-sweep').on('click', function () {
            applySweepMode(!state.isSweep);
        });
        $('#btn-sound').on('click', toggleSound);
        $('#btn-ambient').on('click', toggleAmbient);
        $('#btn-theme').on('click', function () {
            applyTheme(state.themeIndex + 1);
        });
        $('#btn-note, #dial-note-dot').on('click', function () {
            if ($('#note-popover').is('[hidden]')) {
                state.selectedNoteDate = getZonedParts().dateKey;
                openNotePopover();
            } else {
                closeAllPopovers();
            }
        });
        $('#btn-zen').on('click', toggleZenMode);

        // Multi-date reminder popover actions
        $('#note-close-btn').on('click', function () {
            closeAllPopovers();
        });
        $('#note-prev-btn').on('click', function () {
            loadNoteForDate(shiftDateKey(state.selectedNoteDate || getZonedParts().dateKey, -1));
        });
        $('#note-next-btn').on('click', function () {
            loadNoteForDate(shiftDateKey(state.selectedNoteDate || getZonedParts().dateKey, 1));
        });
        $('#note-today-btn').on('click', function () {
            loadNoteForDate(getZonedParts().dateKey);
        });
        $('#note-date-picker').on('change', function () {
            var val = $(this).val();
            if (val) {
                loadNoteForDate(val);
            }
        });
        $('#note-save-btn').on('click', function () {
            var dateKey = state.selectedNoteDate || getZonedParts().dateKey;
            var notes = getSavedNotesMap();
            var text = ($('#note-input').val() || '').trim();
            if (text) {
                notes[dateKey] = text;
                $('#note-feedback').text('SAVED');
            } else {
                delete notes[dateKey];
                $('#note-feedback').text('CLEARED');
            }
            storageSet(STORAGE_KEYS.notes, notes);
            updateNoteIndicators();
        });
        $('#note-clear-btn').on('click', function () {
            var dateKey = state.selectedNoteDate || getZonedParts().dateKey;
            var notes = getSavedNotesMap();
            delete notes[dateKey];
            $('#note-input').val('');
            $('#note-feedback').text('CLEARED');
            storageSet(STORAGE_KEYS.notes, notes);
            updateNoteIndicators();
        });

        // Timer & alarm popover actions
        $('#timer-close-btn').on('click', function () {
            closeAllPopovers();
        });
        $('.timer-preset-btn').on('click', function () {
            var mins = parseInt($(this).attr('data-mins'), 10) || 5;
            state.timer.running = false;
            state.timer.durationSec = mins * 60;
            state.timer.remainingSec = mins * 60;
            storageSet(STORAGE_KEYS.timerDur, state.timer.durationSec);
            state.modeIndex = MODES.indexOf('timer');
            storageSet(STORAGE_KEYS.mode, 'timer');
            $('#timer-feedback').text(mins + 'M READY');
            startClockLoop();
        });
        $('#alarm-set-btn').on('click', function () {
            ensureAudioContext();
            var val = $('#alarm-time-input').val();
            if (!val) {
                return;
            }
            state.alarm.enabled = true;
            state.alarm.time = val;
            storageSet(STORAGE_KEYS.alarm, state.alarm);
            $('#timer-feedback').text('ALARM ' + val);
            renderAlarmChip();
            renderCenterOverlay(getZonedParts());
        });
        $('#alarm-clear-btn').on('click', function () {
            state.alarm.enabled = false;
            clearAlarmVisual();
            storageSet(STORAGE_KEYS.alarm, state.alarm);
            $('#timer-feedback').text('ALARM OFF');
            renderAlarmChip();
            renderCenterOverlay(getZonedParts());
        });
        $('#notify-perm-btn').on('click', function () {
            try {
                if (!window.Notification || typeof window.Notification.requestPermission !== 'function') {
                    $('#timer-feedback').text('Not supported');
                    return;
                }
                window.Notification.requestPermission().then(function (perm) {
                    $('#timer-feedback').text(perm === 'granted' ? 'ALERTS ON' : 'DENIED');
                }).catch(function () {
                    $('#timer-feedback').text('Unavailable');
                });
            } catch (err) {
                $('#timer-feedback').text('Unavailable');
            }
        });

        // Sync fullscreen exit via Esc
        $(document).on('fullscreenchange', function () {
            if (!document.fullscreenElement && state.isZen) {
                state.isZen = false;
                $('body').removeClass('zen-mode');
                $('#hud-zen-icon').attr('class', 'fa fa-expand');
                $('#btn-zen').removeClass('is-active');
            }
        });

        // Keyboard shortcuts
        $(document).on('keydown', function (e) {
            var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea') {
                if (e.key === 'Escape') {
                    closeAllPopovers();
                }
                return;
            }
            var key = e.key ? e.key.toLowerCase() : '';
            if (key === 'm') {
                cycleDialMode();
            } else if (key === 't') {
                applyTheme(state.themeIndex + 1);
            } else if (key === 's') {
                toggleSound();
            } else if (key === 'f') {
                toggleZenMode();
            } else if (key === 'escape') {
                closeAllPopovers();
            } else if (
                key === ' ' &&
                (MODES[state.modeIndex] === 'pomodoro' || MODES[state.modeIndex] === 'stopwatch' || MODES[state.modeIndex] === 'timer')
            ) {
                e.preventDefault();
                $('#dial-play-btn').trigger('click');
            }
        });

        // Responsive scaling listeners
        $(window).on('resize orientationchange', updateResponsiveScale);
        if (typeof ResizeObserver === 'function') {
            var hudNode = document.getElementById('hud-controls');
            if (hudNode) {
                new ResizeObserver(updateResponsiveScale).observe(hudNode);
            }
        }
    }

    /* =========================================================================
       Initialization & Staged Intro Animation
       ========================================================================= */
    function restorePreferences() {
        var savedMode = storageGet(STORAGE_KEYS.mode, 'analog');
        var mIdx = MODES.indexOf(savedMode);
        state.modeIndex = mIdx >= 0 ? mIdx : 0;

        var savedTheme = storageGet(STORAGE_KEYS.theme, 'dark');
        var tIdx = 0;
        for (var i = 0; i < THEMES.length; i++) {
            if (THEMES[i].id === savedTheme) {
                tIdx = i;
                break;
            }
        }
        applyTheme(tIdx);

        var savedTz = storageGet(STORAGE_KEYS.tz, 'local');
        var tzIdx = 0;
        for (var j = 0; j < TIMEZONES.length; j++) {
            if (TIMEZONES[j].id === savedTz) {
                tzIdx = j;
                break;
            }
        }
        state.tzIndex = tzIdx;
        $('#hud-tz-label').text(TIMEZONES[state.tzIndex].label);

        var savedOuter = storageGet(STORAGE_KEYS.outerRing, 'day');
        var oIdx = OUTER_RING_MODES.indexOf(savedOuter);
        applyOuterRingMode(oIdx >= 0 ? oIdx : 0);

        state.isSweep = !!storageGet(STORAGE_KEYS.sweep, false);
        $('#hud-sweep-label').text(state.isSweep ? 'SWEEP' : 'TICK');
        $('#btn-sweep').toggleClass('is-active', state.isSweep);

        var savedDur = storageGet(STORAGE_KEYS.timerDur, 300);
        if (typeof savedDur === 'number' && savedDur >= 60) {
            state.timer.durationSec = savedDur;
            state.timer.remainingSec = savedDur;
        }

        var savedAlarm = storageGet(STORAGE_KEYS.alarm, null);
        if (savedAlarm && typeof savedAlarm.time === 'string') {
            state.alarm = {
                enabled: !!savedAlarm.enabled,
                time: savedAlarm.time
            };
        }
    }

    function init() {
        initPWA();
        updateResponsiveScale();
        initTiltEffect();
        initBatteryMonitor();
        restorePreferences();
        setupGreetingArc();

        $('.day-name-preview').lettering();
        $('.day-name-text').lettering();
        $('.day-preview').lettering();
        $('.day-text').lettering();
        $('.month-preview').lettering();
        $('.month-text').lettering();

        $('.day-preview').fadeTo(10, 1);
        $('.month-preview').fadeTo(10, 1);
        $('.day-name-preview').fadeTo(10, 1);
        $('.center-preview').fadeTo(10, 1);

        var parts = getZonedParts();
        state.lastDateKey = parts.dateKey;
        state.selectedNoteDate = parts.dateKey;

        initWeather();
        loadBars(parts);
        updateNoteIndicators();
        updateOuterProgressRing(parts);
        bindEvents();

        // Set clock hands to exact current time before fade-in
        startClockLoop();

        // Staged ring reveal (preserving original choreography)
        setTimeout(function () {
            $('.day-preview').fadeTo(500, 0);
            $('.day-text').fadeTo(500, 1, function () {
                var p = getZonedParts();
                rotateRing(p.day, SECTIONS_DAY, CHARS_DAY, '#r3', '.day-text', COLOR_DAY);
            });
        }, 500);

        setTimeout(function () {
            $('.month-preview').fadeTo(500, 0);
            $('#weather-icon, .temperature, .weather-condition, .weather-meta').fadeTo(500, 1);
            $('.steps-header, .bars').fadeTo(500, 1);
            $('.month-text').fadeTo(500, 1, function () {
                var p = getZonedParts();
                rotateRing(p.month, SECTIONS_MONTH, CHARS_MONTH, '#r2', '.month-text', COLOR_MONTH);
            });
        }, 1000);

        setTimeout(function () {
            $('.day-name-preview').fadeTo(500, 0);
            $('.day-name-text').fadeTo(500, 1, function () {
                var p = getZonedParts();
                rotateRing(p.dayName, SECTIONS_DAY_NAME, CHARS_DAY_NAME, '#r1', '.day-name-text', COLOR_DAY_NAME);
            });
        }, 1500);

        setTimeout(function () {
            $('.center-preview').fadeTo(500, 0);
            $('.head').fadeTo(500, 0);
            $('.torso').fadeTo(500, 0);
            $('.hand-container').fadeTo(500, 1, function () {
                $('#center-dial').addClass('is-ready');
            });
        }, 2000);
    }

    init();
});
