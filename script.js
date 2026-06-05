const COLORS = ["#176b5b", "#367aa2", "#d89028", "#c45662", "#7667a9", "#5f8f46", "#bb6d35", "#2d8b83"];

const state = {
  processes: [
    { pid: "P1", arrival: 0, burst: 7, priority: 2 },
    { pid: "P2", arrival: 2, burst: 4, priority: 1 },
    { pid: "P3", arrival: 4, burst: 1, priority: 3 },
    { pid: "P4", arrival: 5, burst: 4, priority: 2 },
    { pid: "P5", arrival: 6, burst: 3, priority: 1 }
  ]
};

const algorithmNames = {
  fcfs: "FCFS",
  sjf: "SJF",
  srtf: "SRTF",
  priority: "Priority",
  rr: "Round Robin"
};

const els = {
  algorithm: document.querySelector("#algorithm"),
  quantum: document.querySelector("#quantum"),
  quantumGroup: document.querySelector("#quantumGroup"),
  priorityMode: document.querySelector("#priorityMode"),
  preemptivePriority: document.querySelector("#preemptivePriority"),
  processBody: document.querySelector("#processBody"),
  resultBody: document.querySelector("#resultBody"),
  metricStrip: document.querySelector("#metricStrip"),
  gantt: document.querySelector("#gantt"),
  chartTitle: document.querySelector("#chartTitle"),
  status: document.querySelector("#status"),
  compareList: document.querySelector("#compareList"),
  addProcess: document.querySelector("#addProcess"),
  loadSample: document.querySelector("#loadSample"),
  clearAll: document.querySelector("#clearAll")
};

function cloneProcesses(processes) {
  return processes.map((process, index) => ({
    ...process,
    index,
    remaining: process.burst,
    firstStart: null,
    completion: null
  }));
}

function normalizeProcesses() {
  const seen = new Set();
  return state.processes.map((process, index) => {
    const pid = String(process.pid || `P${index + 1}`).trim();
    const arrival = Number(process.arrival);
    const burst = Number(process.burst);
    const priority = Number(process.priority);

    if (seen.has(pid)) throw new Error("Process IDs must be unique.");
    seen.add(pid);
    if (!Number.isInteger(arrival) || arrival < 0) throw new Error(`${pid} arrival time must be a non-negative integer.`);
    if (!Number.isInteger(burst) || burst <= 0) throw new Error(`${pid} burst time must be a positive integer.`);
    if (!Number.isInteger(priority)) throw new Error(`${pid} priority must be an integer.`);

    return { pid, arrival, burst, priority, index };
  });
}

function pushSegment(segments, pid, start, end) {
  if (end <= start) return;
  const last = segments[segments.length - 1];
  if (last && last.pid === pid && last.end === start) {
    last.end = end;
    return;
  }
  segments.push({ pid, start, end });
}

function finalize(processes, segments) {
  const rows = processes
    .map((process) => {
      const turnaround = process.completion - process.arrival;
      const waiting = turnaround - process.burst;
      const response = process.firstStart - process.arrival;
      return { ...process, turnaround, waiting, response };
    })
    .sort((a, b) => a.index - b.index);

  const count = rows.length || 1;
  const averageWaiting = rows.reduce((sum, row) => sum + row.waiting, 0) / count;
  const averageTurnaround = rows.reduce((sum, row) => sum + row.turnaround, 0) / count;
  const averageResponse = rows.reduce((sum, row) => sum + row.response, 0) / count;
  const lastCompletion = Math.max(...rows.map((row) => row.completion), 0);
  const totalBurst = rows.reduce((sum, row) => sum + row.burst, 0);
  const throughput = lastCompletion ? rows.length / lastCompletion : 0;
  const cpuUtilization = lastCompletion ? (totalBurst / lastCompletion) * 100 : 0;

  return {
    rows,
    segments,
    averages: { averageWaiting, averageTurnaround, averageResponse, throughput, cpuUtilization }
  };
}

function runNonPreemptive(processes, picker) {
  const jobs = cloneProcesses(processes);
  const segments = [];
  let time = 0;
  let completed = 0;

  while (completed < jobs.length) {
    const ready = jobs.filter((job) => job.completion === null && job.arrival <= time);
    if (!ready.length) {
      const nextArrival = Math.min(...jobs.filter((job) => job.completion === null).map((job) => job.arrival));
      pushSegment(segments, "Idle", time, nextArrival);
      time = nextArrival;
      continue;
    }

    const job = picker(ready);
    job.firstStart = time;
    pushSegment(segments, job.pid, time, time + job.burst);
    time += job.burst;
    job.remaining = 0;
    job.completion = time;
    completed += 1;
  }

  return finalize(jobs, segments);
}

function runPreemptive(processes, picker) {
  const jobs = cloneProcesses(processes);
  const segments = [];
  let time = 0;
  let completed = 0;

  while (completed < jobs.length) {
    const ready = jobs.filter((job) => job.remaining > 0 && job.arrival <= time);
    if (!ready.length) {
      const nextArrival = Math.min(...jobs.filter((job) => job.remaining > 0).map((job) => job.arrival));
      pushSegment(segments, "Idle", time, nextArrival);
      time = nextArrival;
      continue;
    }

    const job = picker(ready);
    if (job.firstStart === null) job.firstStart = time;
    pushSegment(segments, job.pid, time, time + 1);
    job.remaining -= 1;
    time += 1;

    if (job.remaining === 0) {
      job.completion = time;
      completed += 1;
    }
  }

  return finalize(jobs, segments);
}

function runRoundRobin(processes, quantum) {
  const jobs = cloneProcesses(processes).sort((a, b) => a.arrival - b.arrival || a.index - b.index);
  const segments = [];
  const queue = [];
  let time = 0;
  let completed = 0;
  let cursor = 0;

  const enqueueArrivals = () => {
    while (cursor < jobs.length && jobs[cursor].arrival <= time) {
      queue.push(jobs[cursor]);
      cursor += 1;
    }
  };

  while (completed < jobs.length) {
    enqueueArrivals();
    if (!queue.length) {
      const nextArrival = jobs[cursor].arrival;
      pushSegment(segments, "Idle", time, nextArrival);
      time = nextArrival;
      enqueueArrivals();
    }

    const job = queue.shift();
    if (job.firstStart === null) job.firstStart = time;
    const slice = Math.min(quantum, job.remaining);
    pushSegment(segments, job.pid, time, time + slice);
    time += slice;
    job.remaining -= slice;
    enqueueArrivals();

    if (job.remaining > 0) {
      queue.push(job);
    } else {
      job.completion = time;
      completed += 1;
    }
  }

  return finalize(jobs, segments);
}

function solve(processes, algorithm, options = {}) {
  if (!processes.length) throw new Error("Add at least one process.");

  if (algorithm === "fcfs") {
    return runNonPreemptive(processes, (ready) =>
      ready.sort((a, b) => a.arrival - b.arrival || a.index - b.index)[0]
    );
  }

  if (algorithm === "sjf") {
    return runNonPreemptive(processes, (ready) =>
      ready.sort((a, b) => a.burst - b.burst || a.arrival - b.arrival || a.index - b.index)[0]
    );
  }

  if (algorithm === "srtf") {
    return runPreemptive(processes, (ready) =>
      ready.sort((a, b) => a.remaining - b.remaining || a.arrival - b.arrival || a.index - b.index)[0]
    );
  }

  if (algorithm === "priority") {
    const picker = (ready) =>
      ready.sort((a, b) => a.priority - b.priority || a.arrival - b.arrival || a.index - b.index)[0];
    return options.preemptivePriority ? runPreemptive(processes, picker) : runNonPreemptive(processes, picker);
  }

  if (algorithm === "rr") {
    return runRoundRobin(processes, options.quantum);
  }

  throw new Error("Choose a scheduling algorithm.");
}

function getOptions() {
  const quantum = Number(els.quantum.value);
  if (!Number.isInteger(quantum) || quantum <= 0) throw new Error("Quantum must be a positive integer.");
  return { quantum, preemptivePriority: els.preemptivePriority.checked };
}

function renderInputs() {
  els.processBody.innerHTML = "";
  state.processes.forEach((process, index) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td><input aria-label="PID ${index + 1}" data-field="pid" data-index="${index}" value="${process.pid}"></td>
      <td><input aria-label="Arrival ${process.pid}" data-field="arrival" data-index="${index}" min="0" step="1" type="number" value="${process.arrival}"></td>
      <td><input aria-label="Burst ${process.pid}" data-field="burst" data-index="${index}" min="1" step="1" type="number" value="${process.burst}"></td>
      <td><input aria-label="Priority ${process.pid}" data-field="priority" data-index="${index}" step="1" type="number" value="${process.priority}"></td>
      <td><button class="remove-button" data-remove="${index}" title="Remove ${process.pid}" type="button">×</button></td>
    `;
    els.processBody.append(row);
  });
}

function renderResults(result) {
  els.resultBody.innerHTML = "";
  result.rows.forEach((row) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${row.pid}</strong></td>
      <td>${row.arrival}</td>
      <td>${row.burst}</td>
      <td>${row.priority}</td>
      <td>${row.completion}</td>
      <td>${row.turnaround}</td>
      <td>${row.waiting}</td>
      <td>${row.response}</td>
    `;
    els.resultBody.append(tr);
  });
}

function renderMetrics(result) {
  const metrics = [
    ["Avg WT", result.averages.averageWaiting],
    ["Avg TAT", result.averages.averageTurnaround],
    ["Avg RT", result.averages.averageResponse],
    ["CPU", `${result.averages.cpuUtilization.toFixed(1)}%`]
  ];

  els.metricStrip.innerHTML = metrics
    .map(([label, value]) => `
      <div class="metric">
        <b>${typeof value === "number" ? value.toFixed(2) : value}</b>
        <span>${label}</span>
      </div>
    `)
    .join("");
}

function colorFor(pid) {
  if (pid === "Idle") return "";
  const number = pid.match(/\d+/);
  const index = number ? Number(number[0]) - 1 : Math.abs([...pid].reduce((sum, char) => sum + char.charCodeAt(0), 0));
  return COLORS[index % COLORS.length];
}

function renderGantt(result) {
  if (!result.segments.length) {
    els.gantt.innerHTML = "";
    return;
  }

  const start = Math.min(...result.segments.map((segment) => segment.start));
  const end = Math.max(...result.segments.map((segment) => segment.end));
  const span = Math.max(end - start, 1);
  const unit = 48;
  const trackWidth = Math.max(680, span * unit);
  const ticks = [start, ...result.segments.map((segment) => segment.end)];
  els.gantt.style.width = `${trackWidth + 28}px`;

  const bars = result.segments
    .map((segment) => {
      const width = (segment.end - segment.start) * (trackWidth / span);
      const baseStyle = `flex:0 0 ${width}px;`;
      const style = segment.pid === "Idle" ? baseStyle : `${baseStyle}background:${colorFor(segment.pid)};`;
      const idleClass = segment.pid === "Idle" ? " idle-segment" : "";
      return `<div class="segment${idleClass}" style="${style}"><span>${segment.pid}</span><small>${segment.end - segment.start}</small></div>`;
    })
    .join("");

  const tickMarks = ticks
    .map((tick) => {
      const left = (tick - start) * (trackWidth / span);
      return `<span class="tick" style="left:${left}px">${tick}</span>`;
    })
    .join("");

  els.gantt.innerHTML = `<div class="bar-row" style="width:${trackWidth}px">${bars}</div><div class="time-row" style="width:${trackWidth}px">${tickMarks}</div>`;
}

function renderCompare(processes, options) {
  const entries = [
    ["fcfs", solve(processes, "fcfs", options)],
    ["sjf", solve(processes, "sjf", options)],
    ["srtf", solve(processes, "srtf", options)],
    ["priority", solve(processes, "priority", { ...options, preemptivePriority: false })],
    ["rr", solve(processes, "rr", options)]
  ];

  els.compareList.innerHTML = entries
    .map(([key, result]) => {
      const suffix = key === "priority" ? " non-preemptive" : key === "rr" ? ` q=${options.quantum}` : "";
      return `
        <div class="compare-card">
          <div>
            <strong>${algorithmNames[key]}${suffix}</strong>
            <span>WT ${result.averages.averageWaiting.toFixed(2)} · TAT ${result.averages.averageTurnaround.toFixed(2)}</span>
          </div>
          <b>${result.averages.averageResponse.toFixed(2)}</b>
        </div>
      `;
    })
    .join("");
}

function updateVisibility() {
  const algorithm = els.algorithm.value;
  els.quantumGroup.style.display = algorithm === "rr" ? "grid" : "none";
  els.priorityMode.style.display = algorithm === "priority" ? "flex" : "none";
}

function render() {
  updateVisibility();
  els.status.value = "";

  try {
    const processes = normalizeProcesses();
    const options = getOptions();
    const algorithm = els.algorithm.value;
    const result = solve(processes, algorithm, options);
    const priorityType = algorithm === "priority" && options.preemptivePriority ? " Preemptive" : "";
    els.chartTitle.textContent = `${algorithmNames[algorithm]}${priorityType} Schedule`;
    renderResults(result);
    renderMetrics(result);
    renderGantt(result);
    renderCompare(processes, options);
  } catch (error) {
    els.status.value = error.message;
    els.resultBody.innerHTML = "";
    els.metricStrip.innerHTML = "";
    els.gantt.innerHTML = "";
    els.compareList.innerHTML = "";
  }
}

function updateProcess(index, field, value) {
  if (field === "pid") {
    state.processes[index][field] = value;
  } else {
    state.processes[index][field] = Number(value);
  }
  render();
}

els.processBody.addEventListener("input", (event) => {
  const input = event.target.closest("input[data-field]");
  if (!input) return;
  updateProcess(Number(input.dataset.index), input.dataset.field, input.value);
});

els.processBody.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-remove]");
  if (!button) return;
  state.processes.splice(Number(button.dataset.remove), 1);
  renderInputs();
  render();
});

els.addProcess.addEventListener("click", () => {
  const next = state.processes.length + 1;
  state.processes.push({ pid: `P${next}`, arrival: 0, burst: 1, priority: next });
  renderInputs();
  render();
});

els.loadSample.addEventListener("click", () => {
  state.processes = [
    { pid: "P1", arrival: 0, burst: 7, priority: 2 },
    { pid: "P2", arrival: 2, burst: 4, priority: 1 },
    { pid: "P3", arrival: 4, burst: 1, priority: 3 },
    { pid: "P4", arrival: 5, burst: 4, priority: 2 },
    { pid: "P5", arrival: 6, burst: 3, priority: 1 }
  ];
  renderInputs();
  render();
});

els.clearAll.addEventListener("click", () => {
  state.processes = [];
  renderInputs();
  render();
});

[els.algorithm, els.quantum, els.preemptivePriority].forEach((control) => {
  control.addEventListener("input", render);
  control.addEventListener("change", render);
});

renderInputs();
render();
