import { getMalayalamMVMDateString } from "@/lib/utils/dateUtils";

// Helper to format time (e.g. "09:00" -> "9:00 AM")
function formatTime12(time24: string): string {
  if (!time24) return "";
  const [hourStr, minStr] = time24.split(":");
  const hour = parseInt(hourStr, 10);
  const ampm = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${minStr} ${ampm}`;
}

export interface PosterFonts {
  shajiBold: string;
  shajiNormal: string;
  athiraBold: string;
  athiraNormal: string;
  gilmerRegular: string;
  gilmerBold: string;
  gilmerMedium: string;
  goboldUplow: string;
  baseNeueSemiBold?: string;
  sankaraBold?: string;
  sankaraNormal?: string;
}

export interface PosterV2Assets {
  headerBase64: string;
  footerBase64: string;
  backgroundBase64: string;
}

function isPhysiotherapyDept(deptName: string, item?: any): boolean {
  if (item?.itemType === "fixed_service") return true;
  if (item?.departmentId === "dept_physiotherapy") return true;
  if (!deptName) return false;
  return (
    deptName === "^nkntbmsXdm]n & dnlm_nentäj³" ||
    deptName === "^nkntbmsXdm¸n & dolm_nentäj³" ||
    deptName === "^nknbmt¯d¸n & dolm_nentej³" ||
    deptName === "^nknbmtXncm_n & dnhm_nentedj³" ||
    deptName.toLowerCase().includes("physiotherapy")
  );
}

function isGeneralOpDept(deptName: string, item: any): boolean {
  return (
    item.departmentId === "dept_general_op" ||
    Boolean(
      deptName &&
        ((deptName.includes("PÈW¬") && deptName.includes("OP")) ||
          (deptName.includes("ജനറൽ") &&
            (deptName.includes("ഒ.പി") || deptName.includes("ഒ പി") || deptName.includes("OP"))) ||
          (deptName.toLowerCase().includes("general") && deptName.toLowerCase().includes("op")))
    ) ||
    Boolean(
      item.departmentNameEnglish &&
        item.departmentNameEnglish.toLowerCase().includes("general") &&
        item.departmentNameEnglish.toLowerCase().includes("op")
    ) ||
    Boolean(
      item.departmentNameMalayalamUnicode &&
        item.departmentNameMalayalamUnicode.includes("ജനറൽ") &&
        (item.departmentNameMalayalamUnicode.includes("ഒ.പി") ||
          item.departmentNameMalayalamUnicode.includes("ഒ പി") ||
          item.departmentNameMalayalamUnicode.includes("OP"))
    )
  );
}

export function generatePosterHtml(
  dateString: string,
  items: any[],
  headerBase64: string,
  footerBase64: string,
  fonts: PosterFonts,
  showPhysiotherapy?: boolean,
  datePositionX?: number,  // distance from LEFT edge (px, out of 1200)
  datePositionY?: number,  // distance from TOP edge (px, out of 1600)
  posterLayout: "v1" | "v2" = "v2",
  v2Assets?: PosterV2Assets
): string {
  if (posterLayout === "v2" && v2Assets) {
    return generatePosterHtmlV2(
      dateString,
      items,
      v2Assets,
      fonts,
      showPhysiotherapy,
      datePositionX,
      datePositionY
    );
  }
  return generatePosterHtmlV1(
    dateString,
    items,
    headerBase64,
    footerBase64,
    fonts,
    showPhysiotherapy,
    datePositionX,
    datePositionY
  );
}

function generatePosterHtmlV2(
  dateString: string,
  items: any[],
  assets: PosterV2Assets,
  fonts: PosterFonts,
  showPhysiotherapy?: boolean,
  datePositionX: number = 80,
  datePositionY: number = 80
): string {
  const mvmDate = getMalayalamMVMDateString(dateString);

  // Separate normal doctor groups from physiotherapy fixed service
  const groupedDepts: { [key: string]: any[] } = {};
  let physioGroup: { name: string; item: any } | null = null;

  items.forEach((item) => {
    const deptName = item.departmentNameMalayalamMVM || item.departmentNameEnglish || "Other";
    if (isPhysiotherapyDept(deptName, item)) {
      if (showPhysiotherapy !== false && !physioGroup) {
        physioGroup = { name: deptName, item };
      }
      return;
    }
    if (!groupedDepts[deptName]) {
      groupedDepts[deptName] = [];
    }
    groupedDepts[deptName].push(item);
  });

  const departmentKeys = Object.keys(groupedDepts);

  // Fixed font sizes & row padding (independent of row count)
  const deptFontSize = 40;
  const docFontSize = 50;
  const qualFontSize = 24;
  const timeFontSize = 27;
  const rowPadY = 18;

  const rowsHtml = departmentKeys
    .map((deptName, deptIdx) => {
      const deptItems = groupedDepts[deptName];
      const isAlt = deptIdx % 2 === 1;

      const docRowsHtml = deptItems
        .map((item) => {
          let docName =
            item.doctorNameMalayalamMVM ||
            item.doctorNameEnglish ||
            item.doctorNameMalayalamUnicode ||
            "[Missing Name]";
          let qual = (item.doctorQualificationEnglish || "").trim();
          if (
            qual === "-" ||
            qual === "—" ||
            qual.toLowerCase() === "nil" ||
            qual.toLowerCase() === "none"
          ) {
            qual = "";
          }

          const isGeneralOp = isGeneralOpDept(deptName, item);
          if (docName === "RMO" || (isGeneralOp && (docName === "[Missing Name]" || !docName))) {
            docName = "RMO";
            qual = "";
          }

          const cleanName = (name: string) =>
            name.toLowerCase().replace(/^(dr|tum)\.?\s*/, "").trim();
          const isEnglish =
            docName === "RMO" ||
            docName.startsWith("Dr.") ||
            (item.doctorNameEnglish && cleanName(docName) === cleanName(item.doctorNameEnglish));

          const docStyle = isEnglish
            ? `font-family: 'Muller', sans-serif; font-weight: 600; font-size: 44px;`
            : `font-family: 'MLKVShaji-Bold', sans-serif; font-size: ${docFontSize}px;`;

          const timeStr = `${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;

          return `
            <div class="v2-doc-row">
              <span class="v2-dot v2-dot-left"></span>
              <span class="v2-dot v2-dot-right"></span>
              <div class="v2-doc-cell" style="padding: ${rowPadY}px 24px ${rowPadY}px 38px;">
                <div class="v2-doc-name" style="${docStyle}">${docName}</div>
                ${qual ? `<div class="v2-doc-qual" style="font-size: ${qualFontSize}px;">${qual}</div>` : ""}
              </div>
              <div class="v2-time-cell" style="padding: ${rowPadY}px 10px ${rowPadY}px 34px;">
                <span class="v2-time-text" style="font-size: ${timeFontSize}px;">${timeStr}</span>
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="v2-dept-group ${isAlt ? "v2-dept-alt" : ""}">
          <div class="v2-dept-cell" style="padding: ${rowPadY}px 22px ${rowPadY}px 14px;">
            <span class="v2-dept-text" style="font-size: ${deptFontSize}px;">${deptName}</span>
          </div>
          <div class="v2-docs-col">
            ${docRowsHtml}
          </div>
        </div>
      `;
    })
    .join("");

  let physioHtml = "";
  if (physioGroup) {
    const pGroup = physioGroup as { name: string; item: any };
    const startTime = pGroup.item?.startTime || "09:00";
    const endTime =
      pGroup.item?.endTime === "17:00" ? "17:00" : pGroup.item?.endTime || "17:00";
    const physioTime = `${formatTime12(startTime)} - ${formatTime12(endTime)}`;
    physioHtml = `
      <div class="v2-physio-card">
        <div class="v2-physio-name">${pGroup.name}</div>
        <div class="v2-physio-time">${physioTime}</div>
      </div>
    `;
  }

  const bgDataUrl = `data:image/png;base64,${assets.backgroundBase64}`;
  const headerDataUrl = `data:image/png;base64,${assets.headerBase64}`;
  const footerDataUrl = `data:image/png;base64,${assets.footerBase64}`;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Daily Doctor Availability Poster</title>
      <style>
        @import url('https://fonts.cdnfonts.com/css/muller');

        @font-face {
          font-family: 'MLKVShaji-Bold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.shajiBold}') format('truetype');
        }
        @font-face {
          font-family: 'MLKVShaji-Normal';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.shajiNormal}') format('truetype');
        }
        @font-face {
          font-family: 'MVMAthira-Bold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.athiraBold}') format('truetype');
        }
        @font-face {
          font-family: 'MVMAthira-Normal';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.athiraNormal}') format('truetype');
        }
        @font-face {
          font-family: 'MVMSankara-Bold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.sankaraBold || fonts.athiraBold}') format('truetype');
        }
        @font-face {
          font-family: 'MVMSankara-Normal';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.sankaraNormal || fonts.athiraNormal}') format('truetype');
        }
        @font-face {
          font-family: 'BaseNeueTrial-SemiBold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.baseNeueSemiBold || fonts.goboldUplow}') format('truetype');
        }
        @font-face {
          font-family: 'Gilmer-Regular';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.gilmerRegular}') format('opentype');
        }
        @font-face {
          font-family: 'Gilmer-Medium';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.gilmerMedium}') format('opentype');
        }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        body {
          width: 1200px;
          background-color: #FFFFFF;
          background-image: url('${bgDataUrl}');
          background-size: cover;
          background-position: center top;
          background-repeat: no-repeat;
          font-family: 'Gilmer-Regular', sans-serif;
          display: flex;
          flex-direction: column;
        }

        .v2-poster {
          width: 1200px;
          display: flex;
          flex-direction: column;
          gap: 50px;
          padding-top: 44px;
          padding-bottom: 44px;
        }

        .v2-header-wrap {
          position: relative;
          width: 100%;
          flex-shrink: 0;
        }

        .v2-header-img {
          width: 100%;
          height: auto;
          display: block;
        }

        .v2-date-pill-text {
          position: absolute;
          left: calc(34.5% - ${datePositionX - 80}px);
          width: 35.5%;
          top: calc(79% + ${datePositionY - 80}px);
          transform: translateY(-50%);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #FFFFFF;
          font-family: 'MVMAthira-Bold', sans-serif;
          font-size: 38px;
          line-height: 1;
          white-space: nowrap;
          pointer-events: none;
        }

        .v2-date-pill-text span {
          transform: translateY(-5px);
          display: inline-block;
        }

        .v2-main {
          display: flex;
          flex-direction: column;
          padding: 0 55px;
        }

        .v2-table {
          position: relative;
          width: 100%;
        }

        .v2-vline-left {
          position: absolute;
          left: 230px;
          top: 0;
          bottom: 0;
          width: 1.5px;
          background-color: rgba(53, 62, 74, 0.35);
          z-index: 2;
        }

        .v2-vline-right {
          position: absolute;
          right: 295px;
          top: 0;
          bottom: 0;
          width: 1.5px;
          background-color: rgba(53, 62, 74, 0.35);
          z-index: 2;
        }

        .v2-dept-group {
          display: grid;
          grid-template-columns: 230px 1fr;
          width: 100%;
          position: relative;
        }

        .v2-dept-alt {
          background-color: rgba(255, 255, 255, 0.62);
        }

        .v2-dept-cell {
          display: flex;
          align-items: center;
          justify-content: flex-start;
        }

        .v2-dept-text {
          font-family: 'MVMSankara-Bold', 'MVMAthira-Bold', sans-serif;
          color: #01A9B1;
          line-height: 0.95;
          word-break: keep-all;
          overflow-wrap: break-word;
          transform: translateY(-5px);
          display: inline-block;
        }

        .v2-docs-col {
          display: flex;
          flex-direction: column;
          width: 100%;
        }

        .v2-doc-row {
          display: grid;
          grid-template-columns: 1fr 295px;
          align-items: center;
          position: relative;
        }

        .v2-dot {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background-color: #01A9B1;
          z-index: 3;
        }

        .v2-dot-left {
          left: -4.25px;
        }

        .v2-dot-right {
          right: 290.75px;
        }

        .v2-doc-cell {
          display: flex;
          flex-direction: column;
          justify-content: center;
        }

        .v2-doc-name {
          color: #0D0E3C;
          line-height: 1.0;
          transform: translateY(-4px);
        }

        .v2-doc-qual {
          font-family: 'Gilmer-Medium', sans-serif;
          color: rgba(53, 62, 74, 0.72);
          margin-top: 5px;
          line-height: 1.05;
          word-break: break-word;
        }

        .v2-time-cell {
          display: flex;
          align-items: center;
          justify-content: flex-start;
        }

        .v2-time-text {
          font-family: 'BaseNeueTrial-SemiBold', sans-serif;
          color: #1e1e1e;
          line-height: 1;
          white-space: nowrap;
        }

        .v2-physio-card {
          margin-top: 28px;
          width: 100%;
          background: rgba(255, 255, 255, 0.78);
          border: 1.5px solid rgba(53, 62, 74, 0.45);
          border-radius: 22px;
          padding: 14px 18px 14px 36px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
        }

        .v2-physio-name {
          font-family: 'MVMSankara-Bold', 'MVMAthira-Bold', sans-serif;
          color: #01A9B1;
          font-size: 42px;
          line-height: 1.0;
          transform: translateY(-5px);
        }

        .v2-physio-time {
          background-color: #01A9B1;
          color: #FFFFFF;
          border-radius: 16px;
          padding: 16px 32px;
          font-family: 'BaseNeueTrial-SemiBold', sans-serif;
          font-size: 33px;
          line-height: 1;
          white-space: nowrap;
          flex-shrink: 0;
        }

        .v2-footer-wrap {
          padding: 0 55px;
          flex-shrink: 0;
        }

        .v2-footer-img {
          width: 100%;
          height: auto;
          display: block;
        }
      </style>
    </head>
    <body>
      <div class="v2-poster">
        <div class="v2-header-wrap">
          <img class="v2-header-img" src="${headerDataUrl}" alt="Header Banner" />
          <div class="v2-date-pill-text">
            <span>${mvmDate}</span>
          </div>
        </div>

        <div class="v2-main">
          <div class="v2-table">
            <div class="v2-vline-left"></div>
            <div class="v2-vline-right"></div>
            ${rowsHtml}
          </div>
          ${physioHtml}
        </div>

        <div class="v2-footer-wrap">
          <img class="v2-footer-img" src="${footerDataUrl}" alt="Footer Banner" />
        </div>
      </div>
    </body>
    </html>
  `;
}

function generatePosterHtmlV1(
  dateString: string,
  items: any[],
  headerBase64: string,
  footerBase64: string,
  fonts: PosterFonts,
  showPhysiotherapy?: boolean,
  datePositionX?: number,  // distance from LEFT edge (px, out of 1200)
  datePositionY?: number    // distance from TOP edge (px, out of 1600)
): string {
  const mvmDate = getMalayalamMVMDateString(dateString);

  // Extract MVM date components for calendar badge overlay
  // Format: "22 BKÌv 2026, i\\n"
  let calDayMonth = "";
  let calYearWeekday = "";
  if (mvmDate) {
    const parts = mvmDate.split(" ");
    if (parts.length >= 4) {
      calDayMonth = `${parts[0]} ${parts[1]}`; // e.g. "22 BKÌv"
      calYearWeekday = `${parts[2]} ${parts[3]}`; // e.g. "2026, i\\n"
    } else {
      calDayMonth = mvmDate;
    }
  }

  // Group items by department to match template merging
  const groupedDepts: { [key: string]: any[] } = {};
  items.forEach((item) => {
    const deptName = item.departmentNameMalayalamMVM || "Other";
    if (showPhysiotherapy === false && (deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm]n & dnlm_nentäj³")) {
      return; // Skip Physiotherapy if toggled off
    }
    if (!groupedDepts[deptName]) {
      groupedDepts[deptName] = [];
    }
    groupedDepts[deptName].push(item);
  });

  const departmentKeys = Object.keys(groupedDepts);
  const rowCount = departmentKeys.length;

  // Dynamic layout scaling based on total department groups
  let deptFontSize = 28;
  let docFontSize = 34;
  let qualFontSize = 18;
  let timeFontSize = 26;
  let rowGap = "20px";
  let docRowHeight = "90px";
  let timeBadgeHeight = "60px";

  if (rowCount <= 3) {
    deptFontSize = 34;
    docFontSize = 40;
    qualFontSize = 22;
    timeFontSize = 32;
    rowGap = "36px";
    docRowHeight = "110px";
    timeBadgeHeight = "72px";
  } else if (rowCount <= 5) {
    deptFontSize = 28;
    docFontSize = 34;
    qualFontSize = 18;
    timeFontSize = 26;
    rowGap = "24px";
    docRowHeight = "95px";
    timeBadgeHeight = "60px";
  }

  // Overrides requested by user
  docFontSize = 50;
  qualFontSize = 24;
  timeFontSize = 27;

  // Render department rows
  const rowsHtml = departmentKeys
    .map((deptName) => {
      const deptItems = groupedDepts[deptName];
      const isPhysio = deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm]n & dnlm_nentäj³";

      if (isPhysio) {
        // Special full-width layout for fixed Physiotherapy
        const endTime = deptItems?.[0]?.endTime === "17:00" ? "18:00" : (deptItems?.[0]?.endTime || "18:00");
        const startTime = deptItems?.[0]?.startTime || "09:00";
        const physioTime = `${formatTime12(startTime)} - ${formatTime12(endTime)}`;

        return `
          <div class="fixed-service-row">
            <div class="fixed-service-card-left">
              <span style="transform: translateY(-14px); display: inline-block; width: 100%;">${deptName}</span>
            </div>
            <div class="fixed-service-card-right">
              <div class="fs-badge">
                <span class="fs-line-1">FÃm Znhkhpw</span>
                <span class="fs-line-1">(RmbÀ Ah[n)</span>
              </div>
              <span class="fs-line-2">${physioTime}</span>
            </div>
          </div>
        `;
      }

      // Normal doctor department group
      return `
        <div class="department-group">
          <!-- Left: Department Badge -->
          <div class="dept-badge-col">
            <div class="dept-badge" style="font-size: 42px;">
              <span style="transform: translateY(-10px); display: inline-block; width: 100%;">${deptName}</span>
            </div>
          </div>
          
          <!-- Middle: Combined White Doctors Card -->
          <div class="doctors-card">
            ${deptItems
          .map((item) => {
            let docName = item.doctorNameMalayalamMVM || item.doctorNameEnglish || item.doctorNameMalayalamUnicode || "[Missing Name]";
            let qual = (item.doctorQualificationEnglish || "").trim();
            if (qual === "-" || qual === "—" || qual.toLowerCase() === "nil" || qual.toLowerCase() === "none") {
              qual = "";
            }

            // Check if department is General OP
            const isGeneralOp =
              item.departmentId === "dept_general_op" ||
              (deptName && (
                (deptName.includes("PÈW¬") && deptName.includes("OP")) ||
                (deptName.includes("ജനറൽ") && (deptName.includes("ഒ.പി") || deptName.includes("ഒ പി") || deptName.includes("OP"))) ||
                (deptName.toLowerCase().includes("general") && deptName.toLowerCase().includes("op"))
              )) ||
              (item.departmentNameEnglish &&
                item.departmentNameEnglish.toLowerCase().includes("general") &&
                item.departmentNameEnglish.toLowerCase().includes("op")
              ) ||
              (item.departmentNameMalayalamUnicode &&
                item.departmentNameMalayalamUnicode.includes("ജനറൽ") &&
                (item.departmentNameMalayalamUnicode.includes("ഒ.പി") || item.departmentNameMalayalamUnicode.includes("ഒ പി") || item.departmentNameMalayalamUnicode.includes("OP"))
              );
            if (docName === "RMO" || (isGeneralOp && (docName === "[Missing Name]" || !docName))) {
              docName = "RMO";
              qual = "";
            }

            // Determine if the displayed name is in English
            const cleanName = (name: string) => name.toLowerCase().replace(/^(dr|tum)\.?\s*/, "").trim();
            const isEnglish = docName === "RMO" ||
              docName.startsWith("Dr.") ||
              (item.doctorNameEnglish && cleanName(docName) === cleanName(item.doctorNameEnglish));

            // Apply Muller font for English doctor names
            const docStyle = isEnglish
              ? "font-family: 'Muller', sans-serif; font-weight: normal; font-size: 44px;"
              : `font-family: 'MLKVShaji-Bold', sans-serif; font-size: ${docFontSize}px;`;

            return `
                  <div class="doctor-info-row" style="min-height: ${docRowHeight}; padding: 12px 0; transform: translateY(-8px);">
                    <div class="doctor-name" style="${docStyle}">${docName}</div>
                    ${qual ? `<div class="doctor-qual" style="font-size: ${qualFontSize}px;">${qual}</div>` : ""}
                  </div>
                `;
          })
          .join('<div class="card-divider"></div>')}
          </div>

          <!-- Right: Time Badges Column -->
          <div class="time-badges-column" style="${deptItems.length > 1 ? 'gap: 12px;' : ''}">
            ${deptItems
          .map((item) => {
            const timeStr = `${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
            const borderRadius = deptItems.length === 1 ? '0 24px 24px 0' : '0 20px 20px 0';
            return `
                  <div class="time-badge-wrapper">
                    <div class="time-badge" style="border-radius: ${borderRadius}; font-size: ${timeFontSize}px; padding: 10px;">
                      <span>${timeStr}</span>
                    </div>
                  </div>
                `;
          })
          .join("")}
          </div>
        </div>
      `;
    })
    .join("");

  const headerDataUrl = `data:image/png;base64,${headerBase64}`;
  const footerDataUrl = `data:image/png;base64,${footerBase64}`;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Daily Doctor Availability Poster</title>
      <style>
        @import url('https://fonts.cdnfonts.com/css/muller');

        @font-face {
          font-family: 'MLKVShaji-Bold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.shajiBold}') format('truetype');
        }
        @font-face {
          font-family: 'MLKVShaji-Normal';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.shajiNormal}') format('truetype');
        }
        @font-face {
          font-family: 'MVMAthira-Bold';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.athiraBold}') format('truetype');
        }
        @font-face {
          font-family: 'MVMAthira-Normal';
          src: url('data:font/truetype;charset=utf-8;base64,${fonts.athiraNormal}') format('truetype');
        }
        @font-face {
          font-family: 'Gilmer-Regular';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.gilmerRegular}') format('opentype');
        }
        @font-face {
          font-family: 'Gilmer-Bold';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.gilmerBold}') format('opentype');
        }
        @font-face {
          font-family: 'Gilmer-Medium';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.gilmerMedium}') format('opentype');
        }
        @font-face {
          font-family: 'Gobold-Uplow';
          src: url('data:font/opentype;charset=utf-8;base64,${fonts.goboldUplow}') format('opentype');
        }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        body {
          width: 1200px;
          min-height: 1600px;
          background-color: #F3EFE9;
          background-image: url('${headerDataUrl}');
          background-size: 100% auto;
          background-position: top center;
          background-repeat: no-repeat;
          font-family: 'Gilmer-Regular', sans-serif;
          position: relative;
          display: flex;
          flex-direction: column;
        }

        /* Main Container */
        .poster-container {
          position: relative;
          z-index: 2;
          width: 100%;
          min-height: 1600px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 240px 35px 45px 35px;
        }

        /* Date overlay absolute positioned over header image card space */
        .calendar-date-overlay {
          position: absolute;
          right: ${datePositionX ?? 80}px;
          top: ${datePositionY ?? 80}px;
          width: 210px;
          height: 98px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          color: white;
          text-align: left;
          pointer-events: none;
          z-index: 10;
        }

        .cal-line-1 {
          font-family: 'MVMAthira-Bold', sans-serif;
          font-size: 34px;
          font-weight: bold;
          line-height: 0.85;
          white-space: nowrap;
        }

        .cal-line-2 {
          font-family: 'MVMAthira-Bold', sans-serif;
          font-size: 34px;
          font-weight: bold;
          line-height: 0.85;
          margin-top: 0px;
          white-space: nowrap;
        }

        /* DYNAMIC SCHEDULE AREA */
        .schedule-area {
          flex: 1;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: ${rowGap};
          margin: 15px 0 25px 0;
        }

        /* Department Group Grid */
        .department-group {
          display: grid;
          grid-template-columns: 310px 535px 285px;
          column-gap: 0;
          align-items: stretch;
          width: 100%;
        }

        /* Left Column: Department Badge */
        .dept-badge-col {
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .dept-badge {
          background-color: #577C8E;
          color: white;
          border-top-left-radius: 24px;
          border-bottom-left-radius: 24px;
          border-top-right-radius: 0;
          border-bottom-right-radius: 0;
          width: 100%;
          height: 120px;
          display: flex;
          align-items: center;
          justify-content: flex-start;
          padding: 15px 20px;
          text-align: left;
          line-height: 1.0;
          font-family: 'MVMAthira-Bold', sans-serif;
          font-weight: bold;
          box-shadow: 0 4px 10px rgba(74, 107, 130, 0.15);
          white-space: normal;
          word-break: keep-all;
          overflow-wrap: break-word;
          overflow: hidden;
        }

        /* Middle Column: Combined Doctors Card */
        .doctors-card {
          background-color: white;
          border: 1px solid #E4E7EB;
          border-radius: 0;
          border-left: none;
          border-right: none;
          padding: 10px 35px;
          display: flex;
          flex-direction: column;
          justify-content: space-around;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.02);
        }

        .doctor-info-row {
          display: flex;
          flex-direction: column;
          justify-content: center;
          box-sizing: border-box;
        }

        .doctor-name {
          font-family: 'MLKVShaji-Bold', sans-serif;
          color: #305C71;
          line-height: 1.0;
          font-weight: bold;
        }

        .doctor-qual {
          font-family: 'Gilmer-Medium', sans-serif;
          color: #95B6C7;
          margin-top: 6px;
          line-height: 0.9;
          word-break: break-word;
        }

        .card-divider {
          height: 1px;
          background-color: #E2E8F0;
          width: 100%;
        }

        /* Right Column: Time Badges */
        .time-badges-column {
          display: flex;
          flex-direction: column;
          height: 100%;
        }

        .time-badge-wrapper {
          display: flex;
          flex: 1;
          width: 100%;
          box-sizing: border-box;
        }

        .time-badge {
          background-color: #577C8E;
          color: white;
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: 'Gobold-Uplow', sans-serif;
          font-weight: normal;
          text-align: center;
          box-shadow: 0 4px 10px rgba(74, 107, 130, 0.15);
          box-sizing: border-box;
        }

        /* FIXED SERVICE ROW STYLE (Physiotherapy) */
        .fixed-service-row {
          display: grid;
          grid-template-columns: 1fr 285px;
          width: 100%;
          height: 163px;
          background-color: white;
          border: 1px solid #E4E7EB;
          border-radius: 24px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.02);
          overflow: hidden;
        }

        .fixed-service-card-left {
          padding: 15px 30px;
          display: flex;
          align-items: center;
          justify-content: flex-start;
          color: #148C8C;
          font-family: 'MVMAthira-Bold', sans-serif;
          font-size: 50px;
          font-weight: bold;
          text-align: left;
          line-height: 0.7;
          word-break: break-word;
          overflow: hidden;
        }

        .fixed-service-card-right {
          background-color: #577C8E;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 4px 15px;
        }

        .fs-badge {
          background-color: #148C8C;
          color: white;
          border-radius: 8px;
          padding: 2px 12px;
          margin-bottom: 12px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          box-shadow: 0 2px 6px rgba(20, 140, 140, 0.15);
        }

        .fs-line-1 {
          font-family: 'MVMAthira-Bold', sans-serif;
          font-size: 32px;
          line-height: 1.15;
          transform: translateY(-8px);
          display: inline-block;
        }

        .fs-line-2 {
          font-family: 'Gobold-Uplow', sans-serif;
          font-size: 27px;
          font-weight: normal;
          color: white;
          line-height: 1;
        }

        /* FOOTER SECTION - RENDERED FROM DYNAMIC IMAGE */
        .footer {
          width: 100%;
          height: 353px;
          margin-top: 15px;
        }

        .footer-banner {
          width: 100%;
          height: 100%;
          object-fit: fill;
        }
      </style>
    </head>
    <body>
      <!-- Date overlay absolute positioned over header image card space -->
      <div class="calendar-date-overlay">
        <span class="cal-line-1">${calDayMonth}</span>
        <span class="cal-line-2">${calYearWeekday}</span>
      </div>

      <div class="poster-container">

        <!-- MIDDLE DYNAMIC SCHEDULE AREA -->
        <div class="schedule-area">
          ${rowsHtml}
        </div>

        <!-- FOOTER FROM PRE-RENDERED BANNER -->
        <div class="footer">
          <img class="footer-banner" src="${footerDataUrl}" alt="Footer Banner">
        </div>
      </div>
    </body>
    </html>
  `;
}
