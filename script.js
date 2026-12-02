"use strict";

let data = [];
let editId = null;
let searchTerm = "";

// ===============================
// BASIC FUNCTIONS
// ===============================

function el(id) {
  return document.getElementById(id);
}

function peso(n) {
  return "₱" + Number(n || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function getDate(d) {
  return String(d.date || d.entry_date || "").slice(0, 10);
}

function getPatientName(d) {
  return d.patientName || d.patient_name || "";
}

function getEndorsedBy(d) {
  return d.endorsedBy || d.endorsed_by || "";
}

function getHospital(d) {
  return d.hospital || "";
}

function amountLGU(d) {
  return Number(d.amountLGU ?? d.amount_lgu ?? 0);
}

function amountAsenso(d) {
  return Number(d.amountAsenso ?? d.amount_asenso ?? 0);
}

function amountDSWD(d) {
  return Number(d.amountDSWD ?? d.amount_dswd ?? 0);
}

function amountPCSO(d) {
  return Number(d.amountPCSO ?? d.amount_pcso ?? 0);
}

function getTotalAmount(d) {
  const total =
    amountLGU(d) +
    amountAsenso(d) +
    amountDSWD(d) +
    amountPCSO(d);

  return total || Number(d.amount || 0);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// ===============================
// GET CLIENT NAME INPUT
// ===============================

function getClientNameInput() {
  return document.querySelector("#add #fName") ||
         document.querySelector('#add input[name="clientName"]');
}

// ===============================
// SEARCH
// ===============================

function matchesSearch(d) {
  if (!searchTerm) return true;

  const all = [
    d.name || "",
    getPatientName(d),
    d.address || "",
    getEndorsedBy(d),
    d.type || "",
    getHospital(d),
    getDate(d)
  ].join(" ").toLowerCase();

  return all.includes(searchTerm);
}

function searchTable() {
  const input = el("searchInput");

  if (!input) return;

  searchTerm = input.value.toLowerCase().trim();
  render();
}

// ===============================
// LOAD DATA
// ===============================

async function loadData() {
  try {
    const response = await fetch("/api/entries", {
      method: "GET",
      headers: {
        "Accept": "application/json"
      }
    });

    if (!response.ok) {
      throw new Error(
        await response.text() || "Failed to load records."
      );
    }

    const result = await response.json();

    if (!Array.isArray(result)) {
      throw new Error("Invalid API response. Expected an array.");
    }

    data = result;

    render();
    renderMonthly();
    renderWeekly();

  } catch (error) {
    console.error("API Load Error:", error);

    if (el("tbody")) {
      el("tbody").innerHTML = `
        <tr>
          <td colspan="13"
              style="text-align:center;color:red;padding:20px;">
            Unable to load records. Please check server connection.
            <br><br>
            ${escapeHTML(error.message)}
          </td>
        </tr>
      `;
    }
  }
}

// ===============================
// RESET FORM
// ===============================

function resetForm() {
  [
    "fDate",
    "fPatientName",
    "fAddress",
    "fEndorsedByName",
    "fType",
    "fHospital",
    "fAmountLGU",
    "fAmountAsenso",
    "fAmountDSWD",
    "fAmountPCSO"
  ].forEach(id => {
    if (el(id)) {
      el(id).value = "";
    }
  });

  const nameInput = getClientNameInput();

  if (nameInput) {
    nameInput.value = "";
  }

  if (el("formTitle")) {
    el("formTitle").textContent = "+ Add Entry";
  }

  if (el("msg")) {
    el("msg").textContent = "";
  }

  editId = null;
}

function cancelEdit() {
  resetForm();

  showPage(
    "dashboard",
    document.querySelectorAll(".menu-btn")[0]
  );
}

// ===============================
// SAVE OR UPDATE ENTRY
// ===============================

async function saveEntry() {
  const dateElement = el("fDate");
  const nameElement = getClientNameInput();
  const typeElement = el("fType");

  if (!dateElement || !typeElement) {
    console.error("Missing form elements:", {
      dateElement: !!dateElement,
      nameElement: !!nameElement,
      typeElement: !!typeElement
    });

    alert("Form error: Please check the Date and Type of Assistance fields.");
    return;
  }

  const date = String(dateElement.value || "").trim();
  const name = String(nameElement?.value || "").trim();
  const type = String(typeElement.value || "").trim();

  // REQUIRED FIELDS: DATE AND TYPE ONLY

  if (!date) {
    alert("Palihog pili ug Date.");
    dateElement.focus();
    return;
  }

  if (!type) {
    alert("Palihog pili ug Type of Assistance.");
    typeElement.focus();
    return;
  }

  // BLANK AMOUNTS AUTOMATICALLY BECOME ZERO

  const amountLGUValue = Number(el("fAmountLGU")?.value || 0);
  const amountAsensoValue = Number(el("fAmountAsenso")?.value || 0);
  const amountDSWDValue = Number(el("fAmountDSWD")?.value || 0);
  const amountPCSOValue = Number(el("fAmountPCSO")?.value || 0);

  const amount =
    amountLGUValue +
    amountAsensoValue +
    amountDSWDValue +
    amountPCSOValue;

  // CHECK INVALID NUMBERS

  if (
    !Number.isFinite(amountLGUValue) ||
    !Number.isFinite(amountAsensoValue) ||
    !Number.isFinite(amountDSWDValue) ||
    !Number.isFinite(amountPCSOValue) ||
    !Number.isFinite(amount)
  ) {
    alert("Palihog check ang imong Amount.");
    return;
  }

  // NEGATIVE AMOUNTS NOT ALLOWED

  if (
    amountLGUValue < 0 ||
    amountAsensoValue < 0 ||
    amountDSWDValue < 0 ||
    amountPCSOValue < 0
  ) {
    alert("Dili pwede negative ang amount!");
    return;
  }

  const isEditing = editId !== null;
  const currentEditId = editId;

  // DATA TO SEND TO SERVER

  const obj = {
    date: date,
    entry_date: date,
    name: name,
    patientName: el("fPatientName")?.value.trim() || "",
    address: el("fAddress")?.value.trim() || "",
    endorsedBy: el("fEndorsedByName")?.value.trim() || "",
    type: type,
    hospital: el("fHospital")?.value.trim() || "",

    amountLGU: amountLGUValue,
    amountAsenso: amountAsensoValue,
    amountDSWD: amountDSWDValue,
    amountPCSO: amountPCSOValue,

    amount: amount
  };

  console.log("DATA BEING SENT:", obj);

  try {
    const url = isEditing
      ? "/api/entries/" + encodeURIComponent(currentEditId)
      : "/api/entries";

    const method = isEditing ? "PUT" : "POST";

    const response = await fetch(url, {
      method: method,
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify(obj)
    });

    const responseText = await response.text();

    if (!response.ok) {
      throw new Error(responseText || "Failed to save entry.");
    }

    resetForm();

    await loadData();

    showPage(
      "dashboard",
      document.querySelectorAll(".menu-btn")[0]
    );

    alert(
      isEditing
        ? "Entry updated successfully!"
        : "Entry saved successfully!"
    );

  } catch (error) {
    console.error("Save Error:", error);

    alert("Dili na-save ang entry.\n\n" + error.message);
  }
}

// ===============================
// DELETE ENTRY
// ===============================

async function delEntry(id) {
  if (!confirm("Are you sure you want to delete this entry?")) {
    return;
  }

  try {
    const response = await fetch(
      "/api/entries/" + encodeURIComponent(id),
      {
        method: "DELETE"
      }
    );

    const responseText = await response.text();

    if (!response.ok) {
      throw new Error(responseText || "Delete failed.");
    }

    await loadData();

    alert("Entry successfully deleted!");

  } catch (error) {
    console.error("Delete Error:", error);

    alert("Dili na-delete ang entry.\n\n" + error.message);
  }
}

// ===============================
// EDIT ENTRY
// ===============================

function editEntry(id) {
  const record = data.find(x => String(x.id) === String(id));

  if (!record) {
    alert("Record not found!");
    return;
  }

  editId = record.id;

  if (el("fDate")) {
    el("fDate").value = getDate(record);
  }

  const nameInput = getClientNameInput();

  if (nameInput) {
    nameInput.value = record.name || "";
  }

  if (el("fPatientName")) {
    el("fPatientName").value = getPatientName(record);
  }

  if (el("fAddress")) {
    el("fAddress").value = record.address || "";
  }

  if (el("fEndorsedByName")) {
    el("fEndorsedByName").value = getEndorsedBy(record);
  }

  if (el("fType")) {
    el("fType").value = record.type || "";
  }

  if (el("fHospital")) {
    el("fHospital").value = getHospital(record);
  }

  if (el("fAmountLGU")) {
    el("fAmountLGU").value = amountLGU(record);
  }

  if (el("fAmountAsenso")) {
    el("fAmountAsenso").value = amountAsenso(record);
  }

  if (el("fAmountDSWD")) {
    el("fAmountDSWD").value = amountDSWD(record);
  }

  if (el("fAmountPCSO")) {
    el("fAmountPCSO").value = amountPCSO(record);
  }

  if (el("formTitle")) {
    el("formTitle").textContent = "✏️ Edit Entry";
  }

  if (el("msg")) {
    el("msg").textContent = "";
  }

  showPage(
    "add",
    document.querySelectorAll(".menu-btn")[1]
  );
}

// ===============================
// PAGE NAVIGATION
// ===============================

function showPage(id, btn) {
  if (!["dashboard", "add", "monthly", "weekly"].includes(id)) {
    return;
  }

  if (id !== "dashboard") {
    searchTerm = "";

    if (el("searchInput")) {
      el("searchInput").value = "";
    }
  }

  ["dashboard", "add", "monthly", "weekly"].forEach(page => {
    if (el(page)) {
      el(page).classList.add("hidden");
    }
  });

  if (el(id)) {
    el(id).classList.remove("hidden");
  }

  document.querySelectorAll(".menu-btn").forEach(button => {
    button.classList.remove("active");
  });

  if (btn) {
    btn.classList.add("active");
  }

  if (id === "dashboard") render();
  if (id === "monthly") renderMonthly();
  if (id === "weekly") renderWeekly();
}

// ===============================
// DASHBOARD TABLE
// ===============================

function render() {
  const tbody = el("tbody");

  if (!tbody) return;

  const filtered = data.filter(matchesSearch);

  tbody.innerHTML = filtered.map((d, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHTML(getDate(d))}</td>
      <td><b>${escapeHTML(d.name || "")}</b></td>
      <td>${escapeHTML(getPatientName(d))}</td>
      <td>${escapeHTML(d.address || "")}</td>
      <td>${escapeHTML(getEndorsedBy(d))}</td>
      <td>${escapeHTML(d.type || "")}</td>
      <td>${escapeHTML(getHospital(d))}</td>
      <td>${peso(amountLGU(d))}</td>
      <td>${peso(amountAsenso(d))}</td>
      <td>${peso(amountDSWD(d))}</td>
      <td>${peso(amountPCSO(d))}</td>
      <td class="no-print">
        <button onclick="editEntry('${escapeHTML(d.id)}')">✏️</button>
        <button onclick="delEntry('${escapeHTML(d.id)}')">🗑️</button>
      </td>
    </tr>
  `).join("") || `
    <tr>
      <td colspan="13" style="text-align:center;padding:20px;">
        No records found.
      </td>
    </tr>
  `;
}

// ===============================
// MONTHLY REPORT
// ===============================

function renderMonthly() {
  const tbody = el("tbodyMonthlyGL");

  if (!tbody) return;

  let monthInput = el("monthlyDate")?.value || "";

  if (!monthInput) {
    const now = new Date();

    monthInput =
      now.getFullYear() + "-" +
      String(now.getMonth() + 1).padStart(2, "0");

    if (el("monthlyDate")) {
      el("monthlyDate").value = monthInput;
    }
  }

  const monthlyList = data.filter(d => {
    return getDate(d).startsWith(monthInput);
  });

  monthlyList.sort((a, b) =>
    getDate(a).localeCompare(getDate(b))
  );

  let totalLGU = 0;
  let totalAsenso = 0;
  let totalDSWD = 0;
  let totalPCSO = 0;
  let grandTotal = 0;

  monthlyList.forEach(d => {
    totalLGU += amountLGU(d);
    totalAsenso += amountAsenso(d);
    totalDSWD += amountDSWD(d);
    totalPCSO += amountPCSO(d);
    grandTotal += getTotalAmount(d);
  });

  tbody.innerHTML = monthlyList.map((d, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHTML(getDate(d))}</td>
      <td>${escapeHTML(d.name || "")}</td>
      <td>${escapeHTML(getPatientName(d))}</td>
      <td>${escapeHTML(d.address || "")}</td>
      <td>${escapeHTML(getEndorsedBy(d))}</td>
      <td>${escapeHTML(d.type || "")}</td>
      <td>${escapeHTML(getHospital(d))}</td>
      <td>${peso(amountLGU(d))}</td>
      <td>${peso(amountAsenso(d))}</td>
      <td>${peso(amountDSWD(d))}</td>
      <td>${peso(amountPCSO(d))}</td>
    </tr>
  `).join("") || `
    <tr>
      <td colspan="12" style="text-align:center;padding:15px;">
        No records for this month.
      </td>
    </tr>
  `;

  if (el("monthlyCount")) {
    el("monthlyCount").textContent = monthlyList.length;
  }

  if (el("monthlyLGU")) {
    el("monthlyLGU").textContent = peso(totalLGU);
  }

  if (el("monthlyAsenso")) {
    el("monthlyAsenso").textContent = peso(totalAsenso);
  }

  if (el("monthlyDSWD")) {
    el("monthlyDSWD").textContent = peso(totalDSWD);
  }

  if (el("monthlyPCSO")) {
    el("monthlyPCSO").textContent = peso(totalPCSO);
  }

  if (el("monthlyTotal")) {
    el("monthlyTotal").textContent = peso(grandTotal);
  }
}

// ===============================
// ISO WEEK FUNCTIONS
// ===============================

function getCurrentISOWeek(date) {
  const d = new Date(Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ));

  const day = d.getUTCDay() || 7;

  d.setUTCDate(d.getUTCDate() + 4 - day);

  const yearStart = new Date(Date.UTC(
    d.getUTCFullYear(),
    0,
    1
  ));

  const week = Math.ceil(
    (((d - yearStart) / 86400000) + 1) / 7
  );

  return d.getUTCFullYear() + "-W" +
    String(week).padStart(2, "0");
}

function getISOWeekStart(weekValue) {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekValue);

  if (!match) return null;

  const year = Number(match[1]);
  const week = Number(match[2]);

  if (week < 1 || week > 53) return null;

  const jan4 = new Date(Date.UTC(year, 0, 4));
  const day = jan4.getUTCDay() || 7;

  const monday = new Date(jan4);

  monday.setUTCDate(
    jan4.getUTCDate() - day + 1 + ((week - 1) * 7)
  );

  return monday;
}

function formatISODate(date) {
  return date.getUTCFullYear() + "-" +
    String(date.getUTCMonth() + 1).padStart(2, "0") + "-" +
    String(date.getUTCDate()).padStart(2, "0");
}

function formatDisplayDate(date) {
  return date.toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
}

// ===============================
// WEEKLY REPORT
// ===============================

function renderWeekly() {
  const weekInput = el("weeklyDate");
  const tbody = el("tbodyWeekly");

  if (!weekInput || !tbody) return;

  if (!weekInput.value) {
    weekInput.value = getCurrentISOWeek(new Date());
  }

  const weekStart = getISOWeekStart(weekInput.value);

  if (!weekStart) return;

  const weekEnd = new Date(weekStart);

  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);

  const startDate = formatISODate(weekStart);
  const endDate = formatISODate(weekEnd);

  if (el("weeklyStart")) {
    el("weeklyStart").textContent =
      formatDisplayDate(weekStart);
  }

  if (el("weeklyEnd")) {
    el("weeklyEnd").textContent =
      formatDisplayDate(weekEnd);
  }

  const weeklyList = data.filter(d => {
    const recordDate = getDate(d);

    return recordDate &&
      recordDate >= startDate &&
      recordDate <= endDate;
  });

  weeklyList.sort((a, b) =>
    getDate(a).localeCompare(getDate(b))
  );

  let totalLGU = 0;
  let totalAsenso = 0;
  let totalDSWD = 0;
  let totalPCSO = 0;
  let grandTotal = 0;

  tbody.innerHTML = weeklyList.map((d, i) => {
    const lgu = amountLGU(d);
    const asenso = amountAsenso(d);
    const dswd = amountDSWD(d);
    const pcso = amountPCSO(d);
    const total = getTotalAmount(d);

    totalLGU += lgu;
    totalAsenso += asenso;
    totalDSWD += dswd;
    totalPCSO += pcso;
    grandTotal += total;

    return `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHTML(getDate(d))}</td>
        <td>${escapeHTML(d.name || "")}</td>
        <td>${escapeHTML(getPatientName(d))}</td>
        <td>${escapeHTML(d.address || "")}</td>
        <td>${escapeHTML(getEndorsedBy(d))}</td>
        <td>${escapeHTML(d.type || "")}</td>
        <td>${escapeHTML(getHospital(d))}</td>
        <td>${peso(lgu)}</td>
        <td>${peso(asenso)}</td>
        <td>${peso(dswd)}</td>
        <td>${peso(pcso)}</td>
        <td><strong>${peso(total)}</strong></td>
      </tr>
    `;
  }).join("") || `
    <tr>
      <td colspan="13" style="text-align:center;padding:18px;">
        No records for this week.
      </td>
    </tr>
  `;

  if (el("weeklyCount")) {
    el("weeklyCount").textContent = weeklyList.length;
  }

  if (el("weeklyLGU")) {
    el("weeklyLGU").textContent = peso(totalLGU);
  }

  if (el("weeklyAsenso")) {
    el("weeklyAsenso").textContent = peso(totalAsenso);
  }

  if (el("weeklyDSWD")) {
    el("weeklyDSWD").textContent = peso(totalDSWD);
  }

  if (el("weeklyPCSO")) {
    el("weeklyPCSO").textContent = peso(totalPCSO);
  }

  if (el("weeklyTotal")) {
    el("weeklyTotal").textContent = peso(grandTotal);
  }
}

// ===============================
// PRINT REPORT
// ===============================

function printReport(report) {
  if (report !== "monthly" && report !== "weekly") {
    return;
  }

  if (report === "monthly") {
    renderMonthly();
  } else {
    renderWeekly();
  }

  document.body.classList.remove(
    "print-monthly",
    "print-weekly"
  );

  document.body.classList.add("print-" + report);

  window.print();
}

// RESTORE PAGE AFTER PRINTING

window.addEventListener("afterprint", function() {
  document.body.classList.remove(
    "print-monthly",
    "print-weekly"
  );
});

// ===============================
// INITIALIZE SYSTEM
// ===============================

document.addEventListener("DOMContentLoaded", function() {
  loadData();
});