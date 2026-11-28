(() => {
  'use strict';

  const MAX_POINTS = 40; // hya values change kr if graph is slow 
  const UPDATE_INTERVAL_MS = 200; // hya values change kr if graph is slow 

  const stationHistory = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  let lastStatusData = null;
  let polling = false;

  const $ = selector => document.querySelector(selector);

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function formatTime(value) {
    if (!value) return '--';

    const date = new Date(value.replace(' ', 'T'));

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function formatManufacturingDate(record) {
    if (record.manufacturing_date) {
      return record.manufacturing_date;
    }

    try {
      const fullRecord = JSON.parse(
        record.full_record_json || '{}'
      );

      return (
        fullRecord.manufacturing_date ||
        '--'
      );
    } catch {
      return '--';
    }
  }

  function setConnectionState(connected) {
    const pill = $('#analyticsLivePill');
    const text = $('#analyticsLiveText');

    if (!pill || !text) return;

    pill.classList.toggle(
      'connection-error',
      !connected
    );

    text.textContent = connected
      ? 'LIVE'
      : 'DISCONNECTED';
  }

  function updateClock() {
    const clock = $('#analyticsClock');

    if (!clock) return;

    clock.textContent =
      new Date().toLocaleTimeString();
  }

  function stationDisplayStatus(station) {
    if (!station.enabled) {
      return 'DISABLED';
    }

    if (!station.running) {
      return 'STOPPED';
    }

    return String(
      station.status || 'WAITING'
    ).toUpperCase();
  }

  function stationStatusClass(status) {
    const value = String(status).toUpperCase();

    if (value === 'PASS') return 'pass';
    if (value === 'FAIL') return 'fail';

    if (
      value.includes('ERROR') ||
      value.includes('FAULT')
    ) {
      return 'error';
    }

    if (
      value === 'WAITING' ||
      value === 'OPENING' ||
      value === 'STARTING'
    ) {
      return 'waiting';
    }

    return '';
  }

  function renderSummary(summary) {
    $('#analyticsCompleted').textContent =
      summary.completed_motors ?? 0;

    $('#analyticsPassed').textContent =
      summary.passed_motors ?? 0;

    $('#analyticsFailed').textContent =
      summary.failed_motors ?? 0;

    const passRate = Number(
      summary.pass_rate ?? 0
    );

    $('#analyticsPassRate').textContent =
      `${passRate.toFixed(1)}%`;
  }

  function renderStations(stations) {
    const container = $('#analyticsStations');

    if (!container) return;

    if (!Array.isArray(stations)) {
      container.innerHTML = (
        '<div class="analytics-empty">' +
        'Waiting for station data...' +
        '</div>'
      );

      return;
    }

    const stationMap = new Map(
      stations.map(station => [
        Number(station.id),
        station,
      ])
    );

    const rows = [];

    for (let stationId = 1; stationId <= 4; stationId++) {
      const station = stationMap.get(stationId);

      if (!station) {
        rows.push(`
          <div class="analytics-station-row">
            <span class="analytics-channel">
              D${stationId}
            </span>

            <span class="analytics-station-name">
              Station ${stationId}
            </span>

            <span class="analytics-station-count">
              --
            </span>

            <span class="analytics-status">
              UNAVAILABLE
            </span>
          </div>
        `);

        continue;
      }

      const status = stationDisplayStatus(station);
      const statusClass = stationStatusClass(status);

      const detected =
        station.detected ??
        station.live_count ??
        '--';

      const reference =
        station.reference ?? '--';

      const count = (
        station.enabled
          ? `${detected} / ${reference}`
          : '--'
      );

      rows.push(`
        <div class="analytics-station-row">
          <span class="analytics-channel">
            D${stationId}
          </span>

          <span
            class="analytics-station-name"
            title="${escapeHtml(station.name)}"
          >
            ${escapeHtml(station.name)}
          </span>

          <span class="analytics-station-count">
            ${escapeHtml(count)}
          </span>

          <span
            class="analytics-status ${statusClass}"
          >
            ${escapeHtml(status)}
          </span>
        </div>
      `);
    }

    container.innerHTML = rows.join('');
  }

  function motorStageMarkup(label, stage) {
    const result = String(
      stage?.result || 'WAITING'
    ).toUpperCase();

    const cssClass =
      result === 'PASS'
        ? 'pass'
        : result === 'FAIL'
          ? 'fail'
          : '';

    const count = stage?.complete
      ? `${stage.detected} / ${stage.reference}`
      : '-- / --';

    return `
      <div class="analytics-motor-stage ${cssClass}">
        <span>${label}</span>
        <b>${escapeHtml(result)}</b>
        <small>${escapeHtml(count)}</small>
      </div>
    `;
  }

  function renderCurrentMotor(motor) {
    const container =
      $('#analyticsCurrentMotor');

    if (!container) return;

    if (!motor) {
      container.innerHTML = `
        <div class="analytics-empty">
          No motor currently active
        </div>
      `;

      return;
    }

    const manufacturingDate =
      motor.manufacturing_date || '--';

    const status = String(
      motor.status || 'INCOMPLETE'
    ).replaceAll('_', ' ');

    container.innerHTML = `
      <div class="analytics-motor-line">
        <span>Serial Number</span>
        <strong>${escapeHtml(motor.barcode)}</strong>
      </div>

      <div class="analytics-motor-line">
        <span>Manufactured</span>
        <strong>${escapeHtml(manufacturingDate)}</strong>
      </div>

      <div class="analytics-motor-line">
        <span>Session Status</span>
        <strong>${escapeHtml(status)}</strong>
      </div>

      <div class="analytics-motor-inspections">
        ${motorStageMarkup(
          'FRONT SHIELD',
          motor.front
        )}

        ${motorStageMarkup(
          'END SHIELD',
          motor.end
        )}
      </div>
    `;
  }

  function resultBadge(value) {
    const result = String(
      value || 'INCOMPLETE'
    ).toUpperCase();

    const cssClass =
      result === 'PASS'
        ? 'pass'
        : result === 'FAIL'
          ? 'fail'
          : '';

    return `
      <span class="analytics-result ${cssClass}">
        ${escapeHtml(result)}
      </span>
    `;
  }

  function inspectionCount(
    detected,
    reference
  ) {
    if (
      detected === null ||
      detected === undefined ||
      reference === null ||
      reference === undefined
    ) {
      return '--';
    }

    return `${detected} / ${reference}`;
  }

  function renderRecentMotors(records) {
    const body = $('#analyticsRecentBody');

    if (!body) return;

    if (
      !Array.isArray(records) ||
      records.length === 0
    ) {
      body.innerHTML = `
        <tr>
          <td
            colspan="6"
            class="analytics-empty-cell"
          >
            No completed motor records
          </td>
        </tr>
      `;

      return;
    }

    body.innerHTML = records.map(record => `
      <tr>
        <td>
          <strong>
            ${escapeHtml(record.barcode)}
          </strong>
        </td>

        <td>
          ${escapeHtml(
            formatManufacturingDate(record)
          )}
        </td>

        <td>
          ${escapeHtml(
            inspectionCount(
              record.front_detected,
              record.front_reference
            )
          )}
        </td>

        <td>
          ${escapeHtml(
            inspectionCount(
              record.end_detected,
              record.end_reference
            )
          )}
        </td>

        <td>
          ${resultBadge(
            record.overall_result
          )}
        </td>

        <td>
          ${escapeHtml(
            formatTime(record.completed_at)
          )}
        </td>
      </tr>
    `).join('');
  }

  function addGraphPoint(stations) {
    const stationMap = new Map(
      (stations || []).map(station => [
        Number(station.id),
        station,
      ])
    );

    for (let stationId = 1; stationId <= 4; stationId++) {
      const station = stationMap.get(stationId);

      const point = {
        timestamp: new Date(),
        detected: null,
        reference: null,
        enabled: false,
        name: `Station ${stationId}`,
      };

      if (station) {
        point.enabled = Boolean(station.enabled);
        point.name = station.name || point.name;

        if (station.enabled) {
          const detected =
            station.live_count ??
            station.detected;

          point.detected =
            Number.isFinite(Number(detected))
              ? Number(detected)
              : null;

          point.reference =
            Number.isFinite(
              Number(station.reference)
            )
              ? Number(station.reference)
              : null;
        }
      }

      stationHistory[stationId].push(point);

      if (
        stationHistory[stationId].length >
        MAX_POINTS
      ) {
        stationHistory[stationId].shift();
      }
    }
  }

  function drawChart() {
    const canvas = $('#boltCountChart');

    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;

    const width = Math.max(
      Math.floor(rect.width),
      300
    );

    const height = Math.max(
      Math.floor(rect.height),
      220
    );

    canvas.width = width * scale;
    canvas.height = height * scale;

    const context =
      canvas.getContext('2d');

    context.setTransform(
      scale,
      0,
      0,
      scale,
      0,
      0
    );

    context.clearRect(0, 0, width, height);

    const margin = {
      top: 24,
      right: 24,
      bottom: 36,
      left: 42,
    };

    const graphWidth =
      width - margin.left - margin.right;

    const graphHeight =
      height - margin.top - margin.bottom;

    let maximumValue = 10;

    Object.values(stationHistory)
      .flat()
      .forEach(point => {
        if (Number.isFinite(point.detected)) {
          maximumValue = Math.max(
            maximumValue,
            point.detected + 2
          );
        }

        if (Number.isFinite(point.reference)) {
          maximumValue = Math.max(
            maximumValue,
            point.reference + 2
          );
        }
      });

    maximumValue = Math.ceil(maximumValue);

    const toX = index => (
      margin.left +
      (
        index /
        Math.max(MAX_POINTS - 1, 1)
      ) *
      graphWidth
    );

    const toY = value => (
      margin.top +
      graphHeight -
      (value / maximumValue) *
      graphHeight
    );

    context.strokeStyle = '#ece5e9';
    context.lineWidth = 1;
    context.fillStyle = '#847a82';
    context.font = '10px Poppins, sans-serif';
    context.textAlign = 'right';
    context.textBaseline = 'middle';

    const gridLines = 5;

    for (
      let index = 0;
      index <= gridLines;
      index++
    ) {
      const value =
        (maximumValue / gridLines) * index;

      const y = toY(value);

      context.beginPath();
      context.moveTo(margin.left, y);
      context.lineTo(width - margin.right, y);
      context.stroke();

      context.fillText(
        String(Math.round(value)),
        margin.left - 8,
        y
      );
    }

    const colors = {
      1: '#b9105e',
      2: '#514955',
      3: '#8f6077',
      4: '#8a7f86',
    };

    for (
      let stationId = 1;
      stationId <= 4;
      stationId++
    ) {
      const history =
        stationHistory[stationId];

      if (!history.length) continue;

      const actualStart =
        MAX_POINTS - history.length;

      context.strokeStyle =
        colors[stationId];

      context.lineWidth =
        stationId <= 2 ? 2 : 1.5;

      context.beginPath();

      let lineStarted = false;

      history.forEach((point, index) => {
        if (
          !point.enabled ||
          !Number.isFinite(point.detected)
        ) {
          lineStarted = false;
          return;
        }

        const x = toX(actualStart + index);
        const y = toY(point.detected);

        if (!lineStarted) {
          context.moveTo(x, y);
          lineStarted = true;
        } else {
          context.lineTo(x, y);
        }
      });

      context.stroke();

      const latestValid = [...history]
        .reverse()
        .find(point =>
          point.enabled &&
          Number.isFinite(point.detected)
        );

      if (latestValid) {
        const lastIndex =
          history.lastIndexOf(latestValid);

        const x = toX(
          actualStart + lastIndex
        );

        const y = toY(
          latestValid.detected
        );

        context.fillStyle =
          colors[stationId];

        context.beginPath();
        context.arc(x, y, 3.5, 0, Math.PI * 2);
        context.fill();
      }

      const latestReference = [...history]
        .reverse()
        .find(point =>
          point.enabled &&
          Number.isFinite(point.reference)
        );

      if (latestReference) {
        const y = toY(
          latestReference.reference
        );

        context.save();

        context.setLineDash([5, 5]);
        context.strokeStyle =
          colors[stationId] + '77';

        context.lineWidth = 1;

        context.beginPath();
        context.moveTo(margin.left, y);
        context.lineTo(
          width - margin.right,
          y
        );
        context.stroke();

        context.restore();
      }
    }

    context.fillStyle = '#847a82';
    context.font = '10px Poppins, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'top';

    const newestHistory =
      stationHistory[1];

    const timestamps = [
      {
        index: 0,
        label: newestHistory[0]
          ? newestHistory[0].timestamp
          : null,
      },
      {
        index: Math.floor(
          (MAX_POINTS - 1) / 2
        ),
        label: newestHistory[
          Math.floor(
            newestHistory.length / 2
          )
        ]?.timestamp,
      },
      {
        index: MAX_POINTS - 1,
        label: newestHistory.at(-1)
          ?.timestamp,
      },
    ];

    timestamps.forEach(item => {
      const label = item.label
        ? item.label.toLocaleTimeString(
            [],
            {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }
          )
        : '--:--:--';

      context.fillText(
        label,
        toX(item.index),
        height - margin.bottom + 10
      );
    });
  }

  async function getJson(url) {
    const response = await fetch(
      `${url}?_=${Date.now()}`,
      {
        cache: 'no-store',
      }
    );

    if (!response.ok) {
      throw new Error(
        `Request failed: ${response.status}`
      );
    }

    return response.json();
  }

  async function refreshAnalytics() {
    if (polling) return;

    polling = true;

    try {
      const [
        statusData,
        analyticsData,
      ] = await Promise.all([
        getJson('/status'),
        getJson('/api/analytics'),
      ]);

      lastStatusData = statusData;

      renderSummary(
        analyticsData.summary || {}
      );

      renderStations(
        statusData.stations || []
      );

      renderCurrentMotor(
        statusData.active_motor ||
        analyticsData.active_motor ||
        null
      );

      renderRecentMotors(
        analyticsData.recent_motors || []
      );

      addGraphPoint(
        statusData.stations || []
      );

      drawChart();
      setConnectionState(true);
    } catch (error) {
      console.error(
        'Analytics refresh failed:',
        error
      );

      setConnectionState(false);
    } finally {
      polling = false;
    }
  }

  window.addEventListener(
    'resize',
    () => {
      if (lastStatusData) {
        drawChart();
      }
    }
  );

  window.addEventListener(
    'DOMContentLoaded',
    () => {
      updateClock();
      refreshAnalytics();

      setInterval(
        updateClock,
        1000
      );

      setInterval(
        refreshAnalytics,
        UPDATE_INTERVAL_MS
      );
    }
  );
})();