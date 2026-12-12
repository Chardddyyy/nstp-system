import ExcelJS from 'exceljs';
import { gradesAPI } from '../services/api';
import { compareStudentsByLastName, getStudentLastName, getStudentFirstName } from './gradeSection';

/**
 * Fetch and convert local or URL image into Base64 for ExcelJS embedding
 */
async function getLogoBase64(filename) {
  try {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const fullPath = `${cleanBase}${filename.replace(/^\//, '')}`;
    const response = await fetch(fullPath);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result;
        if (typeof result === 'string' && result.includes(',')) {
          resolve(result.split(',')[1]);
        } else {
          resolve(null);
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn(`Could not load logo (${filename}):`, err);
    return null;
  }
}

/**
 * GENERATE FORM B: Detailed Student Masterlist (1-Page Width Landscape)
 */
export async function generateChedFormBWorkbook(students = [], batchYear = '2024-2025', deptFilter = 'All') {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('CHED NSTP Form 2-B', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.5,
        bottom: 0.5,
        header: 0.3,
        footer: 0.3
      }
    }
  });

  // 1. Embed Logos in Header (CHED at B1, CvSU at N1)
  const chedLogoBase64 = await getLogoBase64('ched-logo.png');
  const cvsuLogoBase64 = await getLogoBase64('cvsu.png');

  if (chedLogoBase64) {
    try {
      const chedImgId = workbook.addImage({
        base64: chedLogoBase64,
        extension: 'png'
      });
      worksheet.addImage(chedImgId, {
        tl: { col: 1.1, row: 0.1 },
        ext: { width: 68, height: 68 }
      });
    } catch (e) {
      console.warn('CHED logo embed notice:', e);
    }
  }

  if (cvsuLogoBase64) {
    try {
      const cvsuImgId = workbook.addImage({
        base64: cvsuLogoBase64,
        extension: 'png'
      });
      worksheet.addImage(cvsuImgId, {
        tl: { col: 13.1, row: 0.1 },
        ext: { width: 68, height: 68 }
      });
    } catch (e) {
      console.warn('CvSU logo embed notice:', e);
    }
  }

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  const headerFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2EFDA' } // Institutional soft green
  };

  const subHeaderFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF2F2F2' } // Light gray
  };

  // 2. Set Column Widths
  worksheet.columns = [
    { key: 'col1', width: 6 },   // A: No.
    { key: 'col2', width: 16 },  // B: Student No.
    { key: 'col3', width: 18 },  // C: Surname
    { key: 'col4', width: 18 },  // D: First Name
    { key: 'col5', width: 16 },  // E: Middle Name
    { key: 'col6', width: 14 },  // F: Program
    { key: 'col7', width: 9 },   // G: Sex
    { key: 'col8', width: 14 },  // H: Birthdate
    { key: 'col9', width: 15 },  // I: Street/Brgy
    { key: 'col10', width: 10 }, // J: (Merged Brgy)
    { key: 'col11', width: 14 }, // K: Municipality/City
    { key: 'col12', width: 10 }, // L: (Merged City)
    { key: 'col13', width: 14 }, // M: Province
    { key: 'col14', width: 16 }, // N: Contact Number
    { key: 'col15', width: 28 }  // O: Email Address
  ];

  // 3. Institutional Top Titles (Rows 1 to 3)
  worksheet.mergeCells('A1:O1');
  worksheet.getCell('A1').value = 'Republic of the Philippines';
  worksheet.getCell('A1').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A2:O2');
  worksheet.getCell('A2').value = 'Office of the President';
  worksheet.getCell('A2').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A3:O3');
  worksheet.getCell('A3').value = 'Commission on Higher Education';
  worksheet.getCell('A3').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };

  // Form Title (Row 5 & 6)
  worksheet.mergeCells('A5:O5');
  const isSecondSem = String(batchYear).includes('2nd');
  worksheet.getCell('A5').value = isSecondSem ? 'NSTP 2 ENROLLMENT LIST' : 'NSTP 1 ENROLLMENT LIST';
  worksheet.getCell('A5').font = { name: 'Arial', size: 11, bold: true };
  worksheet.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A6:O6');
  worksheet.getCell('A6').value = `Academic Year: ${batchYear}`;
  worksheet.getCell('A6').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A6').alignment = { horizontal: 'center', vertical: 'middle' };

  // Institutional Info (Rows 8 & 9)
  const nstpComponentLabel = deptFilter === 'All' ? 'CWTS / ROTC / LTS' : deptFilter;
  worksheet.getCell('A8').value = 'Name of HEI: Cavite State University - Naic';
  worksheet.getCell('A8').font = { name: 'Arial', size: 9, bold: true };
  worksheet.getCell('M8').value = 'Region: 4A - CALABARZON';
  worksheet.getCell('M8').font = { name: 'Arial', size: 9, bold: true };

  worksheet.getCell('A9').value = 'Address: Bucana Malaki, Naic, Cavite';
  worksheet.getCell('A9').font = { name: 'Arial', size: 9, bold: true };
  worksheet.getCell('M9').value = `NSTP Components: ${nstpComponentLabel}`;
  worksheet.getCell('M9').font = { name: 'Arial', size: 9, bold: true };

  // 4. Build Table Headers (Rows 11 and 12)
  worksheet.mergeCells('A11:A12');
  worksheet.getCell('A11').value = 'No.';

  worksheet.mergeCells('B11:B12');
  worksheet.getCell('B11').value = 'Student No.';

  worksheet.mergeCells('C11:E11');
  worksheet.getCell('C11').value = 'Student Name';
  worksheet.getCell('C12').value = 'Surname';
  worksheet.getCell('D12').value = 'First Name';
  worksheet.getCell('E12').value = 'Middle Name';

  worksheet.mergeCells('F11:F12');
  worksheet.getCell('F11').value = 'Program';

  worksheet.mergeCells('G11:G12');
  worksheet.getCell('G11').value = 'Sex';

  worksheet.mergeCells('H11:H12');
  worksheet.getCell('H11').value = 'Birthdate';

  worksheet.mergeCells('I11:M11');
  worksheet.getCell('I11').value = 'Address';

  worksheet.mergeCells('I12:J12');
  worksheet.getCell('I12').value = 'Street/Barangay';

  worksheet.mergeCells('K12:L12');
  worksheet.getCell('K12').value = 'Municipality/City';

  worksheet.getCell('M12').value = 'Province';

  worksheet.mergeCells('N11:N12');
  worksheet.getCell('N11').value = 'Contact Number';

  worksheet.mergeCells('O11:O12');
  worksheet.getCell('O11').value = 'Email Address';

  // Apply Styling to Rows 11 and 12
  for (let r = 11; r <= 12; r++) {
    const row = worksheet.getRow(r);
    row.height = 22;
    for (let c = 1; c <= 15; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.font = { name: 'Arial', size: r === 11 ? 9 : 8.5, bold: true };
      cell.fill = r === 11 ? headerFill : subHeaderFill;
    }
  }

  // 5. Populate Student Data (Row 13 onwards) - Strictly Sorted A-Z by Last Name
  const startRow = 13;
  const sortedStudents = (students || []).slice().sort(compareStudentsByLastName);
  sortedStudents.forEach((st, idx) => {
    const currentRow = startRow + idx;
    const row = worksheet.getRow(currentRow);
    row.height = 20;

    const surname = getStudentLastName(st);
    const firstName = getStudentFirstName(st);
    let middleName = st.middleName || st.middle_name || '';

    if (!middleName && st.name && st.name.includes(',')) {
      const parts = st.name.split(',');
      const firstParts = (parts[1] || '').trim().split(/\s+/);
      middleName = firstParts.slice(1).join(' ') || '';
    } else if (!middleName && st.name) {
      const nameTokens = st.name.trim().split(/\s+/);
      if (nameTokens.length > 2) {
        middleName = nameTokens[nameTokens.length - 2];
      }
    }

    let street = st.street || st.barangay || '';
    let municipality = st.municipality || st.city || '';
    let province = st.province || 'Cavite';

    if (!street && !municipality && (st.address || st.homeAddress)) {
      const fullAddr = st.address || st.homeAddress || '';
      const addrParts = fullAddr.split(',').map(p => p.trim());
      if (addrParts.length >= 3) {
        street = addrParts[0];
        municipality = addrParts[1];
        province = addrParts.slice(2).join(', ');
      } else if (addrParts.length === 2) {
        street = addrParts[0];
        municipality = addrParts[1];
      } else {
        street = fullAddr;
      }
    }

    let birthdate = '';
    if (st.birthDate) {
      const d = new Date(st.birthDate);
      if (!isNaN(d)) birthdate = `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
      else birthdate = String(st.birthDate);
    } else if (st.birthMonth && st.birthDay && st.birthYear) {
      birthdate = `${st.birthMonth}/${st.birthDay}/${st.birthYear}`;
    }

    const sexVal = (st.sex || st.gender || 'Male').toUpperCase().startsWith('F') ? 'F' : 'M';

    row.getCell(1).value = idx + 1;
    row.getCell(2).value = st.studentId || st.student_no || '';
    row.getCell(3).value = surname;
    row.getCell(4).value = firstName;
    row.getCell(5).value = middleName;
    row.getCell(6).value = st.program || st.course || 'BSIT';
    row.getCell(7).value = sexVal;
    row.getCell(8).value = birthdate;
    row.getCell(9).value = street;
    worksheet.mergeCells(`I${currentRow}:J${currentRow}`);
    row.getCell(11).value = municipality;
    worksheet.mergeCells(`K${currentRow}:L${currentRow}`);
    row.getCell(13).value = province;
    row.getCell(14).value = st.contactNumber || st.contact_no || '';
    row.getCell(15).value = st.email || '';

    // Apply borders and alignments to every cell in data row
    for (let c = 1; c <= 15; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorder;
      cell.font = { name: 'Arial', size: 9 };
      const isLeft = [3, 4, 5, 9, 11, 13].includes(c);
      cell.alignment = {
        horizontal: isLeft ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true
      };
    }
  });

  // 6. Signatories Footer
  const sigRow = startRow + (students || []).length + 2;
  worksheet.getCell(`A${sigRow}`).value = 'Prepared by: NSTP Department Coordinator';
  worksheet.getCell(`A${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  worksheet.getCell(`F${sigRow}`).value = 'Certified Correct: Campus NSTP Director';
  worksheet.getCell(`F${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  worksheet.getCell(`L${sigRow}`).value = 'Approved: Campus Administrator';
  worksheet.getCell(`L${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  return workbook;
}

/**
 * GENERATE FORM A: Summary Number of Enrollment & Graduates of NSTP (Fit to 1 Page)
 */
export async function generateChedFormAWorkbook(students = [], batchYear = '2024-2025', _deptFilter = 'All') {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('OSDS-NSTP Form 2-A', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.5,
        bottom: 0.5,
        header: 0.3,
        footer: 0.3
      }
    }
  });

  // 1. Embed Logos (CvSU at A1, CHED at Y1)
  const cvsuLogoBase64 = await getLogoBase64('cvsu.png');
  const chedLogoBase64 = await getLogoBase64('ched-logo.png');

  if (cvsuLogoBase64) {
    try {
      const cvsuImgId = workbook.addImage({
        base64: cvsuLogoBase64,
        extension: 'png'
      });
      worksheet.addImage(cvsuImgId, {
        tl: { col: 0.1, row: 0.1 },
        ext: { width: 62, height: 62 }
      });
    } catch (e) {
      console.warn('CvSU logo embed notice:', e);
    }
  }

  if (chedLogoBase64) {
    try {
      const chedImgId = workbook.addImage({
        base64: chedLogoBase64,
        extension: 'png'
      });
      worksheet.addImage(chedImgId, {
        tl: { col: 24.1, row: 0.1 },
        ext: { width: 62, height: 62 }
      });
    } catch (e) {
      console.warn('CHED logo embed notice:', e);
    }
  }

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  const headerFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2EFDA' } // Soft green
  };

  const subHeaderFill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF2F2F2' }
  };

  // Set Column Widths (A to Z / 1 to 26)
  worksheet.columns = [
    { key: 'col1', width: 32 },  // A: HEI Name
    { key: 'col2', width: 20 },  // B: Classification
    ...Array.from({ length: 24 }, (_, i) => ({ key: `col${i + 3}`, width: 8.5 })) // C to Z
  ];

  // 2. Institutional Header (Rows 1 to 3)
  worksheet.mergeCells('A1:Z1');
  worksheet.getCell('A1').value = 'Republic of the Philippines';
  worksheet.getCell('A1').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A2:Z2');
  worksheet.getCell('A2').value = 'Office of the President';
  worksheet.getCell('A2').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A3:Z3');
  worksheet.getCell('A3').value = 'Commission on Higher Education';
  worksheet.getCell('A3').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };

  // Form Title (Rows 5 & 6)
  worksheet.mergeCells('A5:Z5');
  worksheet.getCell('A5').value = 'SUMMARY NUMBER OF ENROLLMENT AND GRADUATES OF NSTP';
  worksheet.getCell('A5').font = { name: 'Arial', size: 11, bold: true };
  worksheet.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells('A6:F6');
  worksheet.getCell('A6').value = `Academic Year: ${batchYear}`;
  worksheet.getCell('A6').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A6').alignment = { horizontal: 'left', vertical: 'middle' };

  worksheet.mergeCells('W6:Z6');
  worksheet.getCell('W6').value = 'Region: 4A - CALABARZON';
  worksheet.getCell('W6').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('W6').alignment = { horizontal: 'right', vertical: 'middle' };

  // 3. Header Matrix (Rows 8 to 11)
  // Row 8
  worksheet.mergeCells('A8:A11');
  worksheet.getCell('A8').value = 'NAME OF HEI/CAMPUS';

  worksheet.mergeCells('B8:B11');
  worksheet.getCell('B8').value = 'Classification\n(Private/Public)';

  worksheet.mergeCells('C8:T8');
  worksheet.getCell('C8').value = 'ENROLLMENT';

  worksheet.mergeCells('U8:Z8');
  worksheet.getCell('U8').value = 'GRADUATES';

  // Row 9
  worksheet.mergeCells('C9:H9');
  worksheet.getCell('C9').value = '1st Sem.';

  worksheet.mergeCells('I9:N9');
  worksheet.getCell('I9').value = '2nd Sem.';

  worksheet.mergeCells('O9:T9');
  worksheet.getCell('O9').value = 'Summer';

  worksheet.mergeCells('U9:Z9');
  worksheet.getCell('U9').value = '';

  // Row 10: Tracks (ROTC, LTS, CWTS)
  [3, 9, 15, 21].forEach((semStart) => {
    worksheet.mergeCells(10, semStart, 10, semStart + 1);
    worksheet.getCell(10, semStart).value = 'ROTC';

    worksheet.mergeCells(10, semStart + 2, 10, semStart + 3);
    worksheet.getCell(10, semStart + 2).value = 'LTS';

    worksheet.mergeCells(10, semStart + 4, 10, semStart + 5);
    worksheet.getCell(10, semStart + 4).value = 'CWTS';
  });

  // Row 11: Gender (M, F)
  for (let c = 3; c <= 26; c += 2) {
    worksheet.getCell(11, c).value = 'M';
    worksheet.getCell(11, c + 1).value = 'F';
  }

  // Style Header Matrix (Rows 8 to 11)
  for (let r = 8; r <= 11; r++) {
    const row = worksheet.getRow(r);
    row.height = 20;
    for (let c = 1; c <= 26; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.font = { name: 'Arial', size: r === 8 ? 9 : 8.5, bold: true };
      cell.fill = r === 8 ? headerFill : subHeaderFill;
    }
  }

  // 4. Calculate Aggregate Statistics
  const statsMatrix = {
    sem1: { ROTC: { m: 0, f: 0 }, LTS: { m: 0, f: 0 }, CWTS: { m: 0, f: 0 } },
    sem2: { ROTC: { m: 0, f: 0 }, LTS: { m: 0, f: 0 }, CWTS: { m: 0, f: 0 } },
    summer: { ROTC: { m: 0, f: 0 }, LTS: { m: 0, f: 0 }, CWTS: { m: 0, f: 0 } },
    graduates: { ROTC: { m: 0, f: 0 }, LTS: { m: 0, f: 0 }, CWTS: { m: 0, f: 0 } }
  };

  const yearStrLower = String(batchYear || '').toLowerCase();
  const is1stSemExplicit = yearStrLower.includes('1st') || yearStrLower.includes('first');
  const is2ndSemExplicit = yearStrLower.includes('2nd') || yearStrLower.includes('second');
  const isAnnualExplicit = yearStrLower.includes('annual') || yearStrLower.includes('whole') || yearStrLower.includes('full');

  const isOnly1stSemBatch = is1stSemExplicit || (!is2ndSemExplicit && !isAnnualExplicit && (students || []).every(st => !st.final_grade_2 && (!st.semester || st.semester === '1st Semester')));

  (students || []).forEach((st) => {
    const sexRaw = (st.sex || st.gender || 'Male').toUpperCase();
    const genKey = sexRaw.startsWith('F') ? 'f' : 'm';
    const deptRaw = (st.department || '').toUpperCase();
    let targetDept = null;
    if (deptRaw.includes('ROTC')) targetDept = 'ROTC';
    else if (deptRaw.includes('LTS')) targetDept = 'LTS';
    else if (deptRaw.includes('CWTS')) targetDept = 'CWTS';

    if (!targetDept) return;

    // 1st Semester Enrollees: All enrolled students in cohort
    statsMatrix.sem1[targetDept][genKey] += 1;

    if (isOnly1stSemBatch) {
      // If purely 1st semester batch, 2nd sem and graduates are not yet applicable (0)
      return;
    }

    const g1Str = String(st.final_grade_1 || st.grade_sem1 || (st.semester === '1st Semester' ? st.final_grade : '') || '').trim();
    const g2Str = String(st.final_grade_2 || st.grade_sem2 || (st.semester === '2nd Semester' ? st.final_grade : '') || '').trim();
    const rawFinal = String(st.final_grade || st.grade || '').trim();
    const rawStatus = String(st.status || '').toLowerCase().trim();
    const rawRemarks = String(st.remarks || '').toLowerCase().trim();

    // Grade to check for graduation:
    // In 2nd semester batch or whole year, check 2nd sem grade (g2Str), then rawFinal, then g1Str
    const gradeToCheck = is2ndSemExplicit
      ? (g2Str || rawFinal || g1Str)
      : (g2Str || (st.has_2nd_sem ? rawFinal : ''));
    const numGrad = parseFloat(gradeToCheck);

    const isExplicitFailed = rawStatus === 'failed' || rawRemarks === 'failed' || gradeToCheck.toUpperCase().includes('FAIL') || gradeToCheck.includes('5.0') || numGrad > 3.0;
    const isExplicitDropped = rawStatus === 'dropped' || rawRemarks === 'dropped' || gradeToCheck.toUpperCase().includes('DRP');
    const isExplicitInc = rawStatus === 'incomplete' || rawRemarks === 'incomplete' || gradeToCheck.toUpperCase().includes('INC');

    const isPassingGrade = !isNaN(numGrad) && numGrad >= 1.0 && numGrad <= 3.0 && !isExplicitFailed;
    const isGraduated = !isExplicitFailed && !isExplicitDropped && !isExplicitInc && (
      isPassingGrade || rawStatus === 'graduated' || rawStatus === 'passed'
    );

    // 2nd Semester Enrolled Check:
    // Enrolled in 2nd sem if the batch is 2nd sem, or student semester is 2nd sem, or marked graduated,
    // or has_2nd_sem is true, or has a valid 2nd sem / final grade
    const isSem2Enrolled = is2ndSemExplicit ||
      (st.semester && String(st.semester).toLowerCase().includes('2nd')) ||
      rawStatus === 'graduated' ||
      st.has_2nd_sem === true ||
      Boolean(g2Str && g2Str !== '-') ||
      (st.has_2nd_sem !== false && Boolean(gradeToCheck && gradeToCheck !== '-'));

    if (isSem2Enrolled) {
      statsMatrix.sem2[targetDept][genKey] += 1;

      // Graduates: Passed 2nd semester (1.00 - 3.00, not failed/dropped/incomplete)
      if (isGraduated) {
        statsMatrix.graduates[targetDept][genKey] += 1;
      }
    }
  });

  // Campus Data Row in Row 12 (Contiguous after Row 11 Headers)
  const dataRowIdx = 12;
  const dataRow = worksheet.getRow(dataRowIdx);
  dataRow.height = 22;

  dataRow.getCell(1).value = 'CAVITE STATE UNIVERSITY - NAIC';
  dataRow.getCell(2).value = 'PUBLIC';

  // 1st Sem: ROTC M/F, LTS M/F, CWTS M/F
  dataRow.getCell(3).value = statsMatrix.sem1.ROTC.m;
  dataRow.getCell(4).value = statsMatrix.sem1.ROTC.f;
  dataRow.getCell(5).value = statsMatrix.sem1.LTS.m;
  dataRow.getCell(6).value = statsMatrix.sem1.LTS.f;
  dataRow.getCell(7).value = statsMatrix.sem1.CWTS.m;
  dataRow.getCell(8).value = statsMatrix.sem1.CWTS.f;

  // 2nd Sem: ROTC M/F, LTS M/F, CWTS M/F
  dataRow.getCell(9).value = statsMatrix.sem2.ROTC.m;
  dataRow.getCell(10).value = statsMatrix.sem2.ROTC.f;
  dataRow.getCell(11).value = statsMatrix.sem2.LTS.m;
  dataRow.getCell(12).value = statsMatrix.sem2.LTS.f;
  dataRow.getCell(13).value = statsMatrix.sem2.CWTS.m;
  dataRow.getCell(14).value = statsMatrix.sem2.CWTS.f;

  // Summer: ROTC M/F, LTS M/F, CWTS M/F
  dataRow.getCell(15).value = statsMatrix.summer.ROTC.m;
  dataRow.getCell(16).value = statsMatrix.summer.ROTC.f;
  dataRow.getCell(17).value = statsMatrix.summer.LTS.m;
  dataRow.getCell(18).value = statsMatrix.summer.LTS.f;
  dataRow.getCell(19).value = statsMatrix.summer.CWTS.m;
  dataRow.getCell(20).value = statsMatrix.summer.CWTS.f;

  // Graduates: ROTC M/F, LTS M/F, CWTS M/F
  dataRow.getCell(21).value = statsMatrix.graduates.ROTC.m;
  dataRow.getCell(22).value = statsMatrix.graduates.ROTC.f;
  dataRow.getCell(23).value = statsMatrix.graduates.LTS.m;
  dataRow.getCell(24).value = statsMatrix.graduates.LTS.f;
  dataRow.getCell(25).value = statsMatrix.graduates.CWTS.m;
  dataRow.getCell(26).value = statsMatrix.graduates.CWTS.f;

  // Apply Borders & Styling to Data Row
  for (let c = 1; c <= 26; c++) {
    const cell = dataRow.getCell(c);
    cell.border = thinBorder;
    cell.font = { name: 'Arial', size: 9 };
    cell.alignment = {
      horizontal: c <= 2 ? 'left' : 'center',
      vertical: 'middle'
    };
  }

  // 5. Signatories Footer (Row 15)
  // 5. Signatories Footer (Row 15)
  const sigRow = 15;
  worksheet.getCell(`A${sigRow}`).value = 'Prepared by: NSTP Department Coordinator';
  worksheet.getCell(`A${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  worksheet.getCell(`J${sigRow}`).value = 'Verified by: Campus NSTP Director';
  worksheet.getCell(`J${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  worksheet.getCell(`T${sigRow}`).value = 'Approved: Campus Administrator';
  worksheet.getCell(`T${sigRow}`).font = { name: 'Arial', size: 9, bold: true };

  // 6. Sheet 2: Detailed Student Masterlist Roster (Strictly Alphabetical A - Z by Last Name)
  const rosterSheet = workbook.addWorksheet('Enrollees & Graduates Roster', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });

  if (cvsuLogoBase64) {
    try {
      const cvsuImgId2 = workbook.addImage({ base64: cvsuLogoBase64, extension: 'png' });
      rosterSheet.addImage(cvsuImgId2, { tl: { col: 0.1, row: 0.1 }, ext: { width: 50, height: 50 } });
    } catch (_) {}
  }
  if (chedLogoBase64) {
    try {
      const chedImgId2 = workbook.addImage({ base64: chedLogoBase64, extension: 'png' });
      rosterSheet.addImage(chedImgId2, { tl: { col: 13.1, row: 0.1 }, ext: { width: 50, height: 50 } });
    } catch (_) {}
  }

  rosterSheet.mergeCells('A1:O1');
  rosterSheet.getCell('A1').value = 'CAVITE STATE UNIVERSITY - NAIC CAMPUS';
  rosterSheet.getCell('A1').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF064E3B' } };
  rosterSheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

  rosterSheet.mergeCells('A2:O2');
  rosterSheet.getCell('A2').value = `OSDS-NSTP FORM 2-A: ENROLLEES & GRADUATES ROSTER (A.Y. ${batchYear})`;
  rosterSheet.getCell('A2').font = { name: 'Arial', size: 10, bold: true };
  rosterSheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

  rosterSheet.mergeCells('A3:O3');
  rosterSheet.getCell('A3').value = `Alphabetical Masterlist (Strictly A to Z by Surname) • Component: ${_deptFilter || 'All'} • Generated on ${new Date().toLocaleDateString()}`;
  rosterSheet.getCell('A3').font = { name: 'Arial', size: 9, italic: true };
  rosterSheet.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };

  const rosterHeaders = [
    'No.', 'Student ID', 'Surname', 'First Name', 'Middle Name',
    'Component', 'Degree Program', 'Sex', 'NSTP Section', 'Contact Number',
    'Email Address', '1st Sem Grade', '2nd Sem Grade', 'Final Rating', 'Remarks / Status'
  ];

  const headerRow2 = rosterSheet.getRow(5);
  headerRow2.values = rosterHeaders;
  headerRow2.height = 24;
  headerRow2.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow2.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF064E3B' }
  };
  headerRow2.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const sortedFormAStudents = (students || []).slice().sort(compareStudentsByLastName);
  sortedFormAStudents.forEach((st, idx) => {
    const rIdx = 6 + idx;
    const r = rosterSheet.getRow(rIdx);
    r.height = 20;

    const surname = getStudentLastName(st);
    const firstName = getStudentFirstName(st);
    let middleName = st.middleName || st.middle_name || '';
    if (!middleName && st.name && st.name.includes(',')) {
      const parts = st.name.split(',');
      const firstParts = (parts[1] || '').trim().split(/\s+/);
      middleName = firstParts.slice(1).join(' ') || '';
    }

    const g1 = st.final_grade_1 || (st.semester === '1st Semester' ? st.final_grade : '') || '-';
    const g2 = st.final_grade_2 || (st.semester === '2nd Semester' ? st.final_grade : '') || '-';
    const statusVal = st.remarks || st.status || (g2 && g2 !== '-' ? 'Completed' : 'Enrolled');

    r.values = [
      idx + 1,
      st.studentId || st.student_no || st.id || 'N/A',
      surname,
      firstName,
      middleName,
      st.department || 'CWTS',
      st.program || st.course || 'BSIT',
      (st.sex || st.gender || 'M').toUpperCase().startsWith('F') ? 'F' : 'M',
      st.nstp_section || st.section || '1',
      st.contactNumber || st.contact_no || '',
      st.email || '',
      g1,
      g2,
      st.final_grade || '-',
      statusVal
    ];

    for (let c = 1; c <= 15; c++) {
      const cell = r.getCell(c);
      cell.border = thinBorder;
      cell.font = { name: 'Arial', size: 8.5 };
      cell.alignment = {
        horizontal: [3, 4, 5, 11, 15].includes(c) ? 'left' : 'center',
        vertical: 'middle'
      };
    }
  });

  rosterSheet.columns = [
    { width: 6 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 14 },
    { width: 10 },
    { width: 12 },
    { width: 6 },
    { width: 14 },
    { width: 14 },
    { width: 24 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 20 }
  ];

  return workbook;
}

import { downloadChedFormBPdf, downloadChedFormAPdf, downloadAnnualForm2APdf, downloadGradesSheetPdf, downloadAttendanceMatrixPdf, downloadDailyAttendancePdf } from './chedPdfGenerator';

export { downloadChedFormBPdf, downloadChedFormAPdf, downloadAnnualForm2APdf, downloadGradesSheetPdf, downloadAttendanceMatrixPdf, downloadDailyAttendancePdf };

/**
 * Helper to trigger file download in browser from ExcelJS Buffer
 */
export function saveExcelBuffer(buffer, fileName) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

/**
 * Trigger download of Form 2-B as Excel (.xlsx)
 */
export async function downloadChedFormBExcel(batchOrYear, studentList = null, dept = 'All') {
  let year = typeof batchOrYear === 'object' ? (batchOrYear.year || '2024-2025') : (batchOrYear || '2024-2025');
  const students = studentList || (typeof batchOrYear === 'object' ? (batchOrYear.data?.studentData || batchOrYear.studentData || []) : []);
  const workbook = await generateChedFormBWorkbook(students, year, dept);
  const buffer = await workbook.xlsx.writeBuffer();
  const cleanDept = dept && dept !== 'All' ? `_${dept}` : '';
  saveExcelBuffer(buffer, `CHED_NSTP_Form_2-B${cleanDept}_${year.replace(/\s+/g, '_')}.xlsx`);
}

/**
 * Trigger download of Form 2-A as Excel (.xlsx)
 */
export async function downloadChedFormAExcel(batchOrYear, studentList = null, dept = 'All') {
  let year = typeof batchOrYear === 'object' ? (batchOrYear.year || '2024-2025') : (batchOrYear || '2024-2025');
  let students = studentList || (typeof batchOrYear === 'object' ? (batchOrYear.data?.studentData || batchOrYear.studentData || []) : []);

  // Enrich with latest database grades if not already embedded
  const needsGrades = students.some(s => s.final_grade_1 === undefined && s.final_grade_2 === undefined);
  if (needsGrades) {
    try {
      const records = await gradesAPI.getAll();
      const gMap = {};
      (records || []).forEach(r => {
        const sid = String(r.studentId || r.student_id || '').trim();
        const sem = String(r.semester || '').trim();
        if (sid && sem) gMap[`${sid}_${sem}`] = r.final_grade;
      });
      students = students.map(s => {
        const sid = String(s.studentId || s.student_id || s.id || '').trim();
        const g1 = s.final_grade_1 || gMap[`${sid}_1st Semester`] || (s.semester === '1st Semester' ? s.final_grade : '');
        const g2 = s.final_grade_2 || gMap[`${sid}_2nd Semester`] || (s.semester === '2nd Semester' ? s.final_grade : '');
        return {
          ...s,
          final_grade_1: g1,
          final_grade_2: g2,
          has_2nd_sem: s.has_2nd_sem !== undefined ? s.has_2nd_sem : Boolean(g2 && g2 !== '-')
        };
      });
    } catch (_) {}
  }

  const workbook = await generateChedFormAWorkbook(students, year, dept);
  const buffer = await workbook.xlsx.writeBuffer();
  saveExcelBuffer(buffer, `OSDS_NSTP_Form_2-A_Summary_${year.replace(/\s+/g, '_')}.xlsx`);
}

/**
 * Trigger download of Grades Sheet (Annual or Semester) as Excel (.xlsx)
 */
export async function downloadGradesSheetExcel({
  students = [],
  gradesMap = {},
  isAnnualView = false,
  selectedSchoolYear = '2024-2025',
  selectedSemester = '1st Semester',
  selectedDepartment = 'CWTS',
  selectedSection = 'All',
  getAnnualStudentInfo = null
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  const worksheet = workbook.addWorksheet(isAnnualView ? 'Annual Grades' : 'Semester Grades');

  const title = isAnnualView
    ? `OFFICIAL NSTP ANNUAL GRADE MASTERLIST (A.Y. ${selectedSchoolYear})`
    : `OFFICIAL NSTP GRADE ENCODING SHEET — ${selectedSemester.toUpperCase()} (A.Y. ${selectedSchoolYear})`;

  worksheet.mergeCells('A1:H1');
  worksheet.getCell('A1').value = 'CAVITE STATE UNIVERSITY - NAIC CAMPUS';
  worksheet.getCell('A1').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF064E3B' } };
  worksheet.getCell('A1').alignment = { horizontal: 'center' };

  worksheet.mergeCells('A2:H2');
  worksheet.getCell('A2').value = title;
  worksheet.getCell('A2').font = { name: 'Arial', size: 10, bold: true };
  worksheet.getCell('A2').alignment = { horizontal: 'center' };

  worksheet.mergeCells('A3:H3');
  worksheet.getCell('A3').value = `Department: ${selectedDepartment} | Section: ${selectedSection} | Export Date: ${new Date().toLocaleDateString()}`;
  worksheet.getCell('A3').font = { name: 'Arial', size: 9, italic: true };
  worksheet.getCell('A3').alignment = { horizontal: 'center' };

  const headerRow = worksheet.getRow(5);
  if (isAnnualView) {
    headerRow.values = ['No.', 'Student ID', 'Full Student Name', 'Component', 'Section', '1st Sem Grade', '2nd Sem Grade', 'Annual Final Rating', 'Remarks'];
  } else {
    headerRow.values = ['No.', 'Student ID', 'Full Student Name', 'Component', 'Section', 'Final Grade', 'Remarks', 'Status'];
  }

  headerRow.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF064E3B' }
  };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };

  let rowNum = 6;
  const sortedStudents = (students || []).slice().sort(compareStudentsByLastName);
  sortedStudents.forEach((st, idx) => {
    const sid = st.studentId || st.id;
    const lName = getStudentLastName(st).toUpperCase();
    const fName = getStudentFirstName(st).toUpperCase();
    const mName = (st.middleName || st.middle_name || '').toUpperCase();
    const name = lName ? `${lName}, ${fName}${mName ? ' ' + mName : ''}` : (st.name || '').toUpperCase();
    const row = worksheet.getRow(rowNum);

    if (isAnnualView && getAnnualStudentInfo) {
      const info = getAnnualStudentInfo(sid);
      row.values = [
        idx + 1,
        st.studentId || 'N/A',
        name,
        st.department || selectedDepartment,
        st.nstp_section || st.section || '-',
        info.g1 || '-',
        info.g2 || '-',
        info.finalRating || '-',
        info.overallRemarks || 'Pending'
      ];
    } else {
      const g = gradesMap[sid] || {};
      const finalGrade = g.final_grade || st.final_grade || st.final_grade_2 || st.final_grade_1 || '-';
      const remarks = g.remarks || st.remarks || (finalGrade && finalGrade !== '-' ? (Number(finalGrade) <= 3.0 ? 'Passed' : 'Failed') : 'Pending');
      row.values = [
        idx + 1,
        st.studentId || 'N/A',
        name,
        st.department || selectedDepartment,
        st.nstp_section || st.section || '-',
        finalGrade,
        remarks,
        finalGrade && finalGrade !== '-' ? 'Graded' : 'Pending'
      ];
    }

    row.font = { name: 'Arial', size: 9 };
    row.alignment = { vertical: 'middle' };
    rowNum++;
  });

  worksheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 34 },
    { width: 12 },
    { width: 14 },
    { width: 16 },
    { width: 18 },
    { width: 20 },
    { width: 16 }
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  const fileLabel = isAnnualView ? `NSTP_Annual_Grades_${selectedDepartment}` : `NSTP_Grades_${selectedSemester.replace(/\s+/g, '_')}_${selectedDepartment}`;
  saveExcelBuffer(buffer, `${fileLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Trigger download of Master Attendance Matrix as Excel (.xlsx)
 */
export async function downloadAttendanceMatrixExcel({
  studentMatrixList = [],
  daysArray = [],
  selectedDept = 'CWTS',
  _selectedSchoolYear = '2024-2025'
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  const worksheet = workbook.addWorksheet('Attendance Matrix');

  const activeDays = daysArray.length > 0 ? daysArray : Array.from({ length: 15 }, (_, i) => `Day ${i + 1}`);

  worksheet.mergeCells('A1:V1');
  worksheet.getCell('A1').value = `OFFICIAL MASTER ATTENDANCE LEDGER (DAY 1 TO DAY 15) — ${selectedDept} COMPONENT`;
  worksheet.getCell('A1').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF064E3B' } };
  worksheet.getCell('A1').alignment = { horizontal: 'center' };

  const headerRow = worksheet.getRow(4);
  headerRow.values = [
    'No.',
    'Student ID',
    'Student Name',
    'Dept',
    'Section',
    ...activeDays.map((_, i) => `D${i + 1}`),
    'Present',
    'Absent',
    'Status'
  ];

  headerRow.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF064E3B' }
  };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };

  let rowNum = 5;
  const sortedStudents = studentMatrixList.slice().sort(compareStudentsByLastName);

  sortedStudents.forEach((st, idx) => {
    const row = worksheet.getRow(rowNum);
    const dayChars = activeDays.map(d => {
      const s = st.dayStatuses?.[d];
      if (s === 'Present') return 'P';
      if (s === 'Late') return 'L';
      else if (s === 'Excused') return 'E';
      else if (s === 'Incomplete') return 'INC';
      if (s === 'Absent') return 'A';
      return '-';
    });

    const lName = getStudentLastName(st).toUpperCase();
    const fName = getStudentFirstName(st).toUpperCase();
    const displayName = lName ? (fName ? `${lName}, ${fName}` : lName) : String(st.name || '').toUpperCase();

    row.values = [
      idx + 1,
      st.studentId || 'N/A',
      displayName,
      st.department || selectedDept,
      st.gradeAndSection || st.section || '-',
      ...dayChars,
      st.presentCount || 0,
      st.absentCount || 0,
      st.isAtRisk ? 'WARNING (AT-RISK / 3+ ABSENCES)' : (st.absentCount === 0 ? 'GOOD STANDING' : `${st.absentCount} ABSENCES`)
    ];

    row.font = { name: 'Arial', size: 9 };
    rowNum++;
  });

  worksheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 32 },
    { width: 10 },
    { width: 12 },
    ...activeDays.map(() => ({ width: 5 })),
    { width: 10 },
    { width: 10 },
    { width: 30 }
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  saveExcelBuffer(buffer, `NSTP_Master_Attendance_Matrix_${selectedDept}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Trigger download of Daily Attendance Log as Excel (.xlsx)
 */
export async function downloadDailyAttendanceExcel({
  records = [],
  selectedDay = 'Day 1',
  selectedDept = 'All'
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  const worksheet = workbook.addWorksheet('Daily Attendance');

  worksheet.mergeCells('A1:H1');
  worksheet.getCell('A1').value = `DAILY ATTENDANCE LOG — ${selectedDay.toUpperCase()} (${selectedDept})`;
  worksheet.getCell('A1').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF064E3B' } };
  worksheet.getCell('A1').alignment = { horizontal: 'center' };

  const headerRow = worksheet.getRow(3);
  headerRow.values = ['No.', 'Student Number', 'Full Student Name', 'Component', 'Section', 'Time In', 'Time Out', 'Status'];
  headerRow.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF064E3B' }
  };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };

  let rowNum = 4;
  const sortedRecords = (records || []).slice().sort(compareStudentsByLastName);
  sortedRecords.forEach((r, idx) => {
    const row = worksheet.getRow(rowNum);
    const lName = getStudentLastName(r).toUpperCase();
    const fName = getStudentFirstName(r).toUpperCase();
    const mName = (r.middleName || r.middle_name || '').toUpperCase();
    const displayName = lName ? `${lName}, ${fName}${mName ? ' ' + mName : ''}` : (r.name || r.student_name || 'N/A').toUpperCase();

    row.values = [
      idx + 1,
      r.studentId || r.student_id || 'N/A',
      displayName,
      r.department || r.nstp_dept || 'CWTS',
      r.section || r.grade_section || '-',
      r.timeIn || r.time_in || '-',
      r.timeOut || r.time_out || '-',
      r.status || 'Present'
    ];
    row.font = { name: 'Arial', size: 9 };
    rowNum++;
  });

  worksheet.columns = [
    { width: 6 },
    { width: 18 },
    { width: 34 },
    { width: 12 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 18 }
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  saveExcelBuffer(buffer, `NSTP_Daily_Attendance_${selectedDay.replace(/\s+/g, '_')}_${selectedDept}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Trigger download of System Activity & Audit Trail as Excel (.xlsx)
 */
export async function downloadAuditTrailExcel({
  logs = [],
  formatAuditAction = (a) => ({ label: a }),
  formatAuditDetail = null,
  exportedBy = 'Administrator'
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CvSU Naic NSTP System';
  const worksheet = workbook.addWorksheet('System Audit Trail');

  // Title block
  worksheet.mergeCells('A1:I1');
  worksheet.getCell('A1').value = 'CAVITE STATE UNIVERSITY — NAIC CAMPUS';
  worksheet.getCell('A1').font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF064E3B' } };
  worksheet.getCell('A1').alignment = { horizontal: 'center' };

  worksheet.mergeCells('A2:I2');
  worksheet.getCell('A2').value = 'National Service Training Program (NSTP) Department';
  worksheet.getCell('A2').font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF065F46' } };
  worksheet.getCell('A2').alignment = { horizontal: 'center' };

  worksheet.mergeCells('A3:I3');
  worksheet.getCell('A3').value = 'OFFICIAL SYSTEM ACTIVITY & AUDIT TRAIL LOG';
  worksheet.getCell('A3').font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF1F2937' } };
  worksheet.getCell('A3').alignment = { horizontal: 'center' };

  worksheet.mergeCells('A4:I4');
  const nowStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila', dateStyle: 'full', timeStyle: 'medium' });
  worksheet.getCell('A4').value = `Generated on: ${nowStr} (PHT) • Exported by: ${exportedBy} • Total Log Entries: ${logs.length}`;
  worksheet.getCell('A4').font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF4B5563' } };
  worksheet.getCell('A4').alignment = { horizontal: 'center' };

  // Header Row
  const headerRow = worksheet.getRow(6);
  headerRow.values = [
    'Log ID',
    'Date & Time (PHT)',
    'User Name',
    'Email Address',
    'Role',
    'Department / Component',
    'Action Type',
    'Activity Details & Metadata',
    'IP Address'
  ];
  headerRow.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF064E3B' } // Deep Emerald Green
  };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  headerRow.height = 24;

  let rowNum = 7;
  logs.forEach((log, idx) => {
    const row = worksheet.getRow(rowNum);
    const dateFormatted = log.created_at
      ? new Date(log.created_at).toLocaleString('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : 'N/A';

    const role = log.user_role || (String(log.user_name || '').toLowerCase().includes('admin') ? 'Admin' : 'Instructor');
    const actionLabel = formatAuditAction ? formatAuditAction(log.action).label : (log.action || 'Activity');

    let detailVal = log.detail || 'Standard portal transaction';
    if (typeof formatAuditDetail === 'function') {
      detailVal = formatAuditDetail(detailVal);
    } else if (typeof detailVal === 'string' && detailVal.trim().startsWith('{') && detailVal.trim().endsWith('}')) {
      try {
        const obj = JSON.parse(detailVal.trim());
        if (obj.name && obj.studentId) {
          detailVal = `${obj.name} (${obj.studentId})${obj.department ? ` • ${obj.department}` : ''}${obj.section ? ` • Sec ${obj.section}` : ''}${obj.serialNumber ? ` • Serial: ${obj.serialNumber}` : ''}${obj.status ? ` • Status: ${obj.status}` : ''}`;
        } else if (obj.action === 'batch_save_grades' || obj.savedCount !== undefined) {
          detailVal = `Saved ${obj.savedCount} student grades • ${obj.semester || ''} ${obj.schoolYear || ''}${obj.department ? ` • ${obj.department}` : ''}`;
        } else if (obj.type === 'gdrive_sync' || obj.type === 'json_download') {
          detailVal = obj.type === 'gdrive_sync' ? `Google Drive Sync: ${obj.activity || 'Snapshot'}` : `Downloaded database JSON (${obj.tableCount || 0} tables)`;
        } else if (obj.createdUserId || obj.targetName || (obj.name && obj.email && obj.role)) {
          detailVal = `Staff: ${obj.targetName || obj.name} (${obj.targetEmail || obj.email}) • Role: ${obj.role || 'Instructor'}${obj.department ? ` • Dept: ${obj.department}` : ''}`;
        } else if (obj.title && obj.date) {
          detailVal = `Calendar Event: "${obj.title}" on ${obj.date}${obj.track ? ` • ${obj.track}` : ''}`;
        } else if (obj.archivedYear) {
          detailVal = `Archived Batch: A.Y. ${obj.archivedYear} (${obj.totalStudents || 0} students)${obj.nextBatch ? ` • New Batch: ${obj.nextBatch}` : ''}`;
        } else if (obj.activity && obj.days) {
          detailVal = `Attendance: ${obj.activity} (${obj.days}) • ${obj.savedCount || 0} students credited`;
        } else {
          detailVal = Object.entries(obj).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' | ');
        }
      } catch (_) {}
    }

    row.values = [
      log.id || (idx + 1),
      dateFormatted,
      log.user_name || 'System / Automated',
      log.user_email || 'N/A',
      role,
      log.user_department || 'All / NSTP Office',
      actionLabel,
      detailVal,
      log.ip || '127.0.0.1'
    ];

    row.font = { name: 'Arial', size: 9 };
    row.alignment = { vertical: 'middle' };

    // Zebra striping for readability
    if (idx % 2 === 1) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF9FAFB' }
      };
    }

    // Border
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
      };
    });

    rowNum++;
  });

  worksheet.columns = [
    { width: 10 }, // Log ID
    { width: 22 }, // Date & Time
    { width: 26 }, // User Name
    { width: 28 }, // Email
    { width: 14 }, // Role
    { width: 22 }, // Department
    { width: 28 }, // Action
    { width: 48 }, // Details
    { width: 18 }  // IP Address
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  saveExcelBuffer(buffer, `CvSU_NSTP_Audit_Trail_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Backward compatibility functions
 */
export async function downloadChedFormat(batchOrYear, studentList = null, dept = 'All') {
  return downloadChedFormBPdf(batchOrYear, studentList, dept);
}

export async function downloadChedFormA(batchOrYear, studentList = null, dept = 'All') {
  return downloadChedFormAPdf(batchOrYear, studentList, dept);
}

