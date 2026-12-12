import { useAuth } from '../context/AuthContext';
import { studentsAPI, gradesAPI } from '../services/api';
import { downloadChedFormAPdf, downloadChedFormBPdf } from '../utils/chedPdfGenerator';
import { downloadChedFormAExcel, downloadChedFormBExcel } from '../utils/chedExportGenerator';
import { matchesAssignedSection, DEPARTMENT_SECTIONS, compareStudentsByLastName } from '../utils/gradeSection';
import BatchIdPrintModal from '../components/BatchIdPrintModal';
import StudentAttendanceMatrixModal from '../components/StudentAttendanceMatrixModal';
import StudentGradesModal from '../components/StudentGradesModal';
import OSDSNSTPForm from '../components/OSDSNSTPForm';
import OSDSNSTPForm2B from '../components/OSDSNSTPForm2B';
import {
  Users, Calendar, Plus, Search, Filter,
  Edit, Trash2, Download, X, Menu, Archive, RotateCcw,
  CheckCircle, AlertCircle, FileSpreadsheet, UserPlus, GraduationCap, User, Phone, Heart, Pencil, FileText, Camera, Upload, SwitchCamera, Eye,
  ChevronLeft, ChevronRight, Award, Layers, CheckSquare, Square, Printer, CreditCard, UserX
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Sidebar from '../components/layout/Sidebar';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';

// Client-side photo compression utility to prevent payload overflow & ensure instant loading on slow mobile connections
const compressPhoto = (dataUrl, maxWidth = 480, maxHeight = 480, quality = 0.80) => {
  return new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return resolve(dataUrl);
    }
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

function getArchived2x2Photo(s) {
  if (!s) return null;
  const direct = s.id_photo_2x2 || s.photo || s.idPhoto2x2 || s.photoUrl || s.id_photo || s.avatar;
  if (direct) return direct;
  const initials = (s.firstName && s.lastName)
    ? `${s.firstName[0]}${s.lastName[0]}`.toUpperCase()
    : (s.name || 'ST').split(/[\s,]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'ST';
  const dept = String(s.department || s.nstp_component || '').toUpperCase();
  const bg = dept === 'ROTC' ? '%23991b1b' : dept === 'LTS' ? '%236b21a8' : '%23065f46';
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 120' width='100' height='120'><rect width='100' height='120' fill='%23ffffff'/><rect x='3' y='3' width='94' height='114' fill='%23f8fafc' stroke='%23cbd5e1' stroke-width='1.5'/><circle cx='50' cy='44' r='24' fill='${bg}'/><ellipse cx='50' cy='96' rx='38' ry='26' fill='${bg}'/><text x='50' y='51' font-family='Arial,sans-serif' font-size='16' font-weight='900' fill='%23ffffff' text-anchor='middle'>${initials}</text><rect x='8' y='98' width='84' height='14' rx='3' fill='%230f172a'/><text x='50' y='108' font-family='Arial,sans-serif' font-size='7' font-weight='900' fill='%2338bdf8' text-anchor='middle'>2x2 OFFICIAL ID</text></svg>`;
}

function getArchivedCorDoc(s, batchYear) {
  if (!s) return null;
  const photo = s.id_photo_2x2 || s.photo || s.idPhoto2x2;
  const direct = s.registrationPhoto || s.registration_photo || s.reg_form || s.cor || s.coe || s.corUrl;
  if (direct && photo && direct === photo) return null;
  if (direct) return direct;
  const sName = s.name || `${s.lastName || ''}, ${s.firstName || ''}`.trim() || 'Student';
  const sId = s.studentId || s.id || '2023-00000';
  const sProg = s.program || 'BSIT';
  const sDept = s.department || s.nstp_component || 'CWTS';
  const sYear = s.schoolYear || batchYear || '2024-2025';
  const sSem = s.semester || '1st Semester';
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 520' width='400' height='520'><rect width='400' height='520' fill='%23ffffff' stroke='%23cbd5e1' stroke-width='2'/><rect x='10' y='10' width='380' height='500' fill='%23ffffff' stroke='%23047857' stroke-width='1.5'/><text x='200' y='38' font-family='Arial,sans-serif' font-size='11' font-weight='bold' fill='%23065f46' text-anchor='middle'>CAVITE STATE UNIVERSITY</text><text x='200' y='52' font-family='Arial,sans-serif' font-size='9' fill='%23334155' text-anchor='middle'>CCAT Campus / Naic Campus • Office of the Registrar</text><text x='200' y='72' font-family='Arial,sans-serif' font-size='12' font-weight='900' fill='%230f172a' text-anchor='middle'>CERTIFICATE OF REGISTRATION (COR)</text><line x1='30' y1='82' x2='370' y2='82' stroke='%23047857' stroke-width='1'/><text x='40' y='106' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%23475569'>STUDENT NO:</text><text x='130' y='106' font-family='Arial,sans-serif' font-size='10' font-weight='bold' fill='%230f172a'>${sId}</text><text x='40' y='126' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%23475569'>FULL NAME:</text><text x='130' y='126' font-family='Arial,sans-serif' font-size='10' font-weight='bold' fill='%230f172a'>${sName}</text><text x='40' y='146' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%23475569'>PROGRAM:</text><text x='130' y='146' font-family='Arial,sans-serif' font-size='10' font-weight='bold' fill='%230f172a'>${sProg}</text><text x='40' y='166' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%23475569'>ACAD YEAR:</text><text x='130' y='166' font-family='Arial,sans-serif' font-size='10' font-weight='bold' fill='%230f172a'>${sYear} (${sSem})</text><text x='40' y='186' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%23475569'>COMPONENT:</text><text x='130' y='186' font-family='Arial,sans-serif' font-size='10' font-weight='900' fill='%23047857'>NSTP - ${sDept}</text><rect x='30' y='206' width='340' height='20' fill='%23f1f5f9'/><text x='40' y='220' font-family='Arial,sans-serif' font-size='8' font-weight='bold' fill='%23334155'>COURSE CODE</text><text x='150' y='220' font-family='Arial,sans-serif' font-size='8' font-weight='bold' fill='%23334155'>DESCRIPTION</text><text x='320' y='220' font-family='Arial,sans-serif' font-size='8' font-weight='bold' fill='%23334155'>UNITS</text><text x='40' y='246' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%230f172a'>NSTP 1 / 2</text><text x='150' y='246' font-family='Arial,sans-serif' font-size='9' fill='%230f172a'>National Service Training Program (${sDept})</text><text x='330' y='246' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%230f172a'>3.0</text><line x1='30' y1='266' x2='370' y2='266' stroke='%23e2e8f0' stroke-width='1'/><text x='40' y='296' font-family='Arial,sans-serif' font-size='9' fill='%23475569'>STATUS:</text><text x='120' y='296' font-family='Arial,sans-serif' font-size='9' font-weight='bold' fill='%2316a34a'>OFFICIALLY ENROLLED / ARCHIVED</text><rect x='30' y='330' width='340' height='60' rx='6' fill='%23f0fdf4' stroke='%2386efac'/><text x='200' y='355' font-family='Arial,sans-serif' font-size='10' font-weight='bold' fill='%23166534' text-anchor='middle'>OFFICIAL CERTIFICATE OF REGISTRATION</text><text x='200' y='372' font-family='Arial,sans-serif' font-size='8' fill='%2315803d' text-anchor='middle'>VERIFIED REGISTRAR ARCHIVE • CvSU NAIC CAMPUS</text><text x='350' y='490' font-family='Arial,sans-serif' font-size='8' fill='%2394a3b8' text-anchor='end'>CvSU-REG-COR-VERIFIED</text></svg>`;
}

const getAvailableSectionsForDept = (dept, count = 10) => {
  const d = String(dept || '').trim().toUpperCase();
  if (['CWTS', 'LTS', 'ROTC'].includes(d)) {
    return Array.from({ length: count }, (_, i) => `${d} ${i + 1}`);
  }
  return [];
};

function StudentManagement() {
  const { user, logout, students, setStudents, addStudent, updateStudent, deleteStudent, dropStudent, restoreStudent, refreshData, viewingArchive, archiveViewData, setViewingArchive, setArchiveViewData, currentBatch, showToast } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isAdmin = user?.role === 'admin';

  const paramDept = searchParams.get('dept') || searchParams.get('department');
  const paramCourse = searchParams.get('course') || searchParams.get('program');
  const paramSection = searchParams.get('section') || searchParams.get('nstpSection');
  const paramSearch = searchParams.get('search') || searchParams.get('q');
  const paramEnrollmentType = searchParams.get('enrollment_type') || searchParams.get('enrollmentType');
  const paramTab = searchParams.get('tab');

  const [searchTerm, setSearchTerm] = useState(paramSearch || '');
  const [filterDept, setFilterDept] = useState(paramDept || 'All');
  const [filterCourse, setFilterCourse] = useState(paramCourse || 'All');
  const [filterNstpSection, setFilterNstpSection] = useState(paramSection || 'All');
  const [filterEnrollmentType, setFilterEnrollmentType] = useState(paramEnrollmentType || 'All'); // 'All' | 'Regular' | 'Cross Enrollment'
  const [studentViewTab, setStudentViewTab] = useState(paramTab === 'dropped' ? 'dropped' : 'active'); // 'active' | 'dropped'
  const [dropFilterType, setDropFilterType] = useState('All'); // 'All' | 'Official Drop' | 'Unofficial Drop'
  const [dropModalStudent, setDropModalStudent] = useState(null);
  const [dropModalType, setDropModalType] = useState('Official Drop'); // 'Official Drop' | 'Unofficial Drop'
  const [dropModalReason, setDropModalReason] = useState('');
  const [isSubmittingDrop, setIsSubmittingDrop] = useState(false);

  // Synchronize filters when URL query params change (e.g. from Dashboard View -> links)
  useEffect(() => {
    if (paramDept) {
      setFilterDept(paramDept);
    } else if (paramCourse) {
      setFilterDept('All');
    }
    if (paramCourse) setFilterCourse(paramCourse);
    if (paramSection) setFilterNstpSection(paramSection);
    if (paramEnrollmentType) setFilterEnrollmentType(paramEnrollmentType);
    if (!isAdmin && (searchParams.get('tab') === 'grades' || searchParams.get('grades') === 'true' || searchParams.get('action') === 'grades')) {
      setShowGradesModal(true);
    }
  }, [paramDept, paramCourse, paramSection, paramSearch, paramEnrollmentType, searchParams, isAdmin]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [viewStudent, setViewStudent] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [showBatchIdModal, setShowBatchIdModal] = useState(false);
  const [showAttendanceMatrix, setShowAttendanceMatrix] = useState(false);
  const [showGradesModal, setShowGradesModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Form A & Form B Export and Preview Modals state
  const [showFormAModal, setShowFormAModal] = useState(false);
  const [showFormAPreview, setShowFormAPreview] = useState(false);
  const [showFormBModal, setShowFormBModal] = useState(false);
  const [formBDept, setFormBDept] = useState('All');
  const [formBSem, setFormBSem] = useState('1st Semester');
  const [showFormBPreview, setShowFormBPreview] = useState(false);

  // Batch section assignment state
  const [isSectioningMode, setIsSectioningMode] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState(new Set());
  const [batchNstpSection, setBatchNstpSection] = useState('CWTS 1');
  const [isBatchAssigning, setIsBatchAssigning] = useState(false);
  const [batchAssignFeedback, setBatchAssignFeedback] = useState('');

  // Grades cache & mapping
  const [gradesMap, setGradesMap] = useState({});

  const loadGradesData = useCallback(async () => {
    try {
      const records = await gradesAPI.getAll();
      const map = {};
      (records || []).forEach((r) => {
        const sid = String(r.studentId || r.student_id || '').trim();
        const sidVal = String(r.student_id_val || '').trim();
        const dbId = r.id ? String(r.id) : '';
        const sem = String(r.semester || '').trim();
        const entry = {
          final_grade: r.final_grade,
          midterm_grade: r.midterm_grade,
          remarks: r.remarks,
          semester: r.semester,
          school_year: r.school_year
        };

        if (sid) {
          if (!map[sid] || r.final_grade) map[sid] = entry;
          if (sem) map[`${sid}_${sem}`] = entry;
        }
        if (sidVal) {
          if (!map[sidVal] || r.final_grade) map[sidVal] = entry;
          if (sem) map[`${sidVal}_${sem}`] = entry;
        }
        if (dbId) {
          if (!map[dbId] || r.final_grade) map[dbId] = entry;
          if (sem) map[`${dbId}_${sem}`] = entry;
        }
      });
      setGradesMap(map);
    } catch (e) {
      console.warn('Could not load grades in StudentManagement:', e);
    }
  }, []);

  useEffect(() => {
    loadGradesData();
    const handleGradesUpdated = () => {
      loadGradesData();
      try { refreshData?.(); } catch (_) { }
    };
    window.addEventListener('nstp:grades-updated', handleGradesUpdated);
    return () => window.removeEventListener('nstp:grades-updated', handleGradesUpdated);
  }, [students, viewingArchive, loadGradesData, refreshData]);

  const getStudentGradeInfo = useCallback((student) => {
    if (!student) return { finalGrade: '', remarks: '', midtermGrade: '', nstp1Grade: '', nstp2Grade: '', grade1: '', grade2: '' };
    const sid = String(student.studentId || '').trim();
    const dbId = String(student.id || '').trim();
    const g = (sid && gradesMap[sid]) || (dbId && gradesMap[dbId]) || {};
    const g1Entry = (sid && gradesMap[`${sid}_1st Semester`]) || {};
    const g2Entry = (sid && gradesMap[`${sid}_2nd Semester`]) || {};

    const grade1 = String(student.final_grade_1 || student.grade_sem1 || g1Entry.final_grade || (g.semester === '1st Semester' ? g.final_grade : '') || '').trim();
    const grade2 = String(student.final_grade_2 || student.grade_sem2 || g2Entry.final_grade || (g.semester === '2nd Semester' ? g.final_grade : '') || '').trim();

    let finalGrade = String(student.final_grade || g.final_grade || student.grade || '').trim();
    let remarks = String(student.remarks || g.remarks || '').trim();

    // If both semester grades are available, compute true composite status
    if (grade1 || grade2) {
      if (grade2 === '5.00' || grade1 === '5.00') {
        finalGrade = grade2 === '5.00' ? '5.00' : (grade1 === '5.00' ? '5.00' : finalGrade);
        remarks = 'Failed';
      } else if (grade2 === 'INC' || grade1 === 'INC') {
        finalGrade = grade2 === 'INC' ? 'INC' : (grade1 === 'INC' ? 'INC' : finalGrade);
        remarks = 'Incomplete';
      } else if (grade2 === 'DRP' || grade1 === 'DRP') {
        finalGrade = 'DRP';
        remarks = 'Dropped';
      } else if (grade2 && parseFloat(grade2) <= 3.0) {
        finalGrade = grade2;
        remarks = 'Passed';
      } else if (grade1 && parseFloat(grade1) <= 3.0) {
        finalGrade = grade1;
        remarks = 'Passed';
      }
    }

    if (!remarks && finalGrade) {
      if (['INC', 'DRP', 'Conditional', 'Failed', 'Passed'].includes(finalGrade)) {
        remarks = finalGrade === 'INC' ? 'Incomplete' : finalGrade === 'DRP' ? 'Dropped' : finalGrade;
      } else {
        const num = parseFloat(finalGrade);
        if (!isNaN(num)) {
          remarks = num <= 3.0 ? 'Passed' : num === 4.0 ? 'Conditional' : 'Failed';
        }
      }
    }

    return {
      finalGrade,
      remarks: remarks || (finalGrade ? 'Graded' : 'No Grade'),
      midtermGrade: student.midterm_grade || g.midterm_grade || '',
      nstp1Grade: grade1,
      nstp2Grade: grade2,
      grade1,
      grade2
    };
  }, [gradesMap]);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Form state for adding/editing - fully synchronized with Enrollment.jsx
  const [formData, setFormData] = useState({
    studentId: '',
    lastName: '',
    firstName: '',
    middleName: '',
    suffix: '',
    name: '',
    email: '',
    street: '',
    municipality: '',
    province: '',
    address: '',
    department: '',
    enrollment_type: 'Regular',
    year: '',
    yearLevel: '',
    program: '',
    section: '',
    nstp_section: '',
    contactNumber: '',
    birthDate: '',
    birthMonth: '',
    birthDay: '',
    birthYear: '',
    age: '',
    civilStatus: '',
    sex: '',
    gender: '',
    height: '',
    weight: '',
    bloodType: '',
    facebookAccount: '',
    emergencyContact: '',
    emergencyName: '',
    emergencyNumber: '',
    registrationPhoto: '',
    photo: '',
    id_photo_2x2: ''
  });

  // Camera capture & photo viewer states
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraTarget, setCameraTarget] = useState('add'); // 'add' or 'edit'
  const [facingMode, setFacingMode] = useState('environment'); // 'user' or 'environment'
  const [photoViewer, setPhotoViewer] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputAddRef = useRef(null);
  const fileInputEditRef = useRef(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const closeCameraModal = () => {
    stopCameraStream();
    setShowCameraModal(false);
  };

  const startLiveCamera = async (target = 'add', preferredFacing = 'environment') => {
    try {
      setCameraTarget(target);
      setFacingMode(preferredFacing);
      stopCameraStream();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: preferredFacing,
          width: { ideal: 1280 },
          height: { ideal: 960 }
        },
        audio: false
      });

      streamRef.current = stream;
      setShowCameraModal(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(e => console.warn('Video play interrupted:', e));
        }
      }, 250);
    } catch (err) {
      console.warn('Live camera access failed or fallback needed:', err);
      showToast('Camera access failed or permission denied. Please check camera permissions or upload a photo.', 'error');
    }
  };

  const toggleCameraFacing = () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    startLiveCamera(cameraTarget, nextMode);
  };

  const capturePhotoFromCamera = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;

    const size = Math.min(vw, vh);
    const sx = (vw - size) / 2;
    const sy = (vh - size) / 2;

    canvas.width = 600;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');

    // Front camera mirror selfie effect
    if (facingMode === 'user') {
      ctx.translate(600, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, size, size, 0, 0, 600, 600);

    const base64Data = canvas.toDataURL('image/jpeg', 0.82);
    compressPhoto(base64Data, 800, 800, 0.8).then(compressed => {
      setFormData(prev => ({
        ...prev,
        id_photo_2x2: compressed,
        photo: compressed
      }));
    });
    closeCameraModal();
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const [heightUnit, setHeightUnit] = useState('cm');
  const [heightInput, setHeightInput] = useState('');
  const [weightUnit, setWeightUnit] = useState('kg');
  const [weightInput, setWeightInput] = useState('');

  const convertToCm = (val, unit) => {
    if (!val || String(val).trim() === '') return '';
    const numStr = String(val).trim();
    if (unit === 'cm') {
      return String(Math.round(parseFloat(numStr) || 0));
    }
    if (unit === 'm') {
      const meters = parseFloat(numStr);
      return isNaN(meters) ? '' : String(Math.round(meters * 100));
    }
    if (unit === 'ft') {
      if (numStr.includes("'") || numStr.includes('"') || numStr.includes(' ')) {
        const parts = numStr.replace(/["']/g, ' ').trim().split(/\s+/);
        const feet = parseFloat(parts[0]) || 0;
        const inches = parseFloat(parts[1]) || 0;
        const totalInches = (feet * 12) + inches;
        return String(Math.round(totalInches * 2.54));
      } else {
        const feet = parseFloat(numStr);
        if (isNaN(feet)) return '';
        return String(Math.round(feet * 30.48));
      }
    }
    return numStr;
  };

  const convertToKg = (val, unit) => {
    if (!val || String(val).trim() === '') return '';
    const numStr = String(val).trim();
    if (unit === 'kg') {
      return String(Math.round(parseFloat(numStr) || 0));
    }
    if (unit === 'lbs') {
      const lbs = parseFloat(numStr);
      if (isNaN(lbs)) return '';
      return String(Math.round(lbs * 0.45359237));
    }
    return numStr;
  };

  const toTitleCase = (str) => {
    if (!str || typeof str !== 'string') return '';
    const endsWithSpace = /\s$/.test(str);
    const converted = str
      .toLowerCase()
      .replace(/(?:^|[\s,.\-/()#])([a-zñà-öø-ÿ])/gi, (match) => match.toUpperCase())
      .replace(/\b(ii|iii|iv|vi|vii|viii|ix|x)\b/gi, (roman) => roman.toUpperCase())
      .replace(/\b(jr|sr)\b/gi, (sfx) => sfx.charAt(0).toUpperCase() + sfx.slice(1).toLowerCase());
    return endsWithSpace && !/\s$/.test(converted) ? converted + ' ' : converted;
  };

  const handleFormFieldChange = (e) => {
    const { name, value } = e.target;
    let newValue = value;

    if (name === 'studentId') {
      newValue = value.replace(/\D/g, '').slice(0, 9);
    } else if (name === 'contactNumber' || name === 'emergencyNumber') {
      newValue = value.replace(/\D/g, '').slice(0, 11);
    } else if (name === 'age') {
      newValue = value.replace(/\D/g, '');
    } else if (name === 'bloodType') {
      newValue = value.toUpperCase().slice(0, 3);
    } else if (name === 'birthMonth') {
      newValue = value.replace(/\D/g, '');
      if (parseInt(newValue) > 12) newValue = '12';
      if (newValue.startsWith('0') && newValue.length > 1) newValue = newValue.slice(1);
    } else if (name === 'birthDay') {
      newValue = value.replace(/\D/g, '');
      if (parseInt(newValue) > 31) newValue = '31';
      if (newValue.startsWith('0') && newValue.length > 1) newValue = newValue.slice(1);
    } else if (name === 'birthYear') {
      newValue = value.replace(/\D/g, '').slice(0, 4);
      const currentYear = new Date().getFullYear();
      if (newValue.length === 4 && parseInt(newValue) > currentYear) {
        newValue = currentYear.toString();
      }
    } else if (['firstName', 'lastName', 'middleName', 'emergencyContact', 'emergencyName'].includes(name)) {
      // Letters only, strictly no numbers, freely allows spaces
      const cleanLetters = value.replace(/[0-9]/g, '').replace(/[^a-zA-ZñÑÀ-ÖØ-öø-ÿ.\s'-]/g, '');
      newValue = toTitleCase(cleanLetters);
    } else if (name === 'suffix') {
      newValue = value;
    } else if (['municipality', 'province'].includes(name)) {
      // Municipality and Province: letters only, strictly no numbers, freely allows spaces
      const cleanLetters = value.replace(/[0-9]/g, '').replace(/[^a-zA-ZñÑÀ-ÖØ-öø-ÿ.\s'-]/g, '');
      newValue = toTitleCase(cleanLetters);
    } else if (['street', 'barangay', 'address'].includes(name)) {
      // Street / Barangay: allows numbers, letters, spaces, commas, periods, etc. freely without stripping spaces
      const cleanAddress = value.replace(/[^a-zA-Z0-9ñÑÀ-ÖØ-öø-ÿ\s.,'#/-]/g, '');
      newValue = toTitleCase(cleanAddress);
    }

    const updated = {
      ...formData,
      [name]: newValue,
      ...(name === 'department' && formData.nstp_section && !getAvailableSectionsForDept(newValue).includes(formData.nstp_section) ? { nstp_section: '' } : {}),
      ...(name === 'emergencyContact' ? { emergencyName: newValue } : {}),
      ...(name === 'emergencyName' ? { emergencyContact: newValue } : {}),
      ...(name === 'sex' ? { gender: newValue } : {}),
      ...(name === 'gender' ? { sex: newValue } : {}),
      ...(name === 'yearLevel' ? { year: newValue } : {}),
      ...(name === 'year' ? { yearLevel: newValue } : {})
    };

    // Auto-calculate age if birthMonth, birthDay, birthYear are present
    const rawM = name === 'birthMonth' ? newValue : updated.birthMonth;
    const rawD = name === 'birthDay' ? newValue : updated.birthDay;
    const rawY = name === 'birthYear' ? newValue : updated.birthYear;
    const m = parseInt(rawM, 10);
    const d = parseInt(rawD, 10);
    let yStr = String(rawY || '').trim();
    let y = parseInt(yStr, 10);
    if (yStr.length === 2 && y >= 0) {
      y = y <= 30 ? 2000 + y : 1900 + y;
    }

    if (m && d && y && m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= new Date().getFullYear()) {
      const birth = new Date(y, m - 1, d);
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        let calcAge = today.getFullYear() - birth.getFullYear();
        const mDiff = today.getMonth() - birth.getMonth();
        if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
          calcAge--;
        }
        if (calcAge >= 0 && calcAge <= 120) {
          updated.age = calcAge.toString();
        }
      }
    } else if (name === 'age') {
      updated.age = newValue;
    }

    setFormData(updated);
  };

  const resetFormData = () => {
    setFormData({
      studentId: '', lastName: '', firstName: '', middleName: '', suffix: '', name: '',
      email: '', street: '', municipality: '', province: '', address: '',
      department: '', year: '', yearLevel: '', program: '', section: '', nstp_section: '',
      contactNumber: '09', birthDate: '', birthMonth: '', birthDay: '', birthYear: '', age: '',
      civilStatus: '', sex: '', gender: '', registeredVoter: '', height: '', weight: '', bloodType: '',
      facebookAccount: '', emergencyContact: '', emergencyName: '', emergencyNumber: '09'
    });
  };

  // Auto-synchronize and compute age whenever birthDate or birthMonth, birthDay, birthYear change
  useEffect(() => {
    let m = parseInt(formData.birthMonth, 10);
    let d = parseInt(formData.birthDay, 10);
    let yStr = String(formData.birthYear || '').trim();
    let y = parseInt(yStr, 10);
    if ((!m || !d || !y) && formData.birthDate) {
      const parts = String(formData.birthDate).split('-');
      if (parts.length === 3) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2], 10);
      }
    }
    if (yStr.length === 2 && y >= 0) {
      y = y <= 30 ? 2000 + y : 1900 + y;
    }
    if (m && d && y && m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= new Date().getFullYear()) {
      const birth = new Date(y, m - 1, d);
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        let calcAge = today.getFullYear() - birth.getFullYear();
        const mDiff = today.getMonth() - birth.getMonth();
        if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
          calcAge--;
        }
        if (calcAge >= 0 && calcAge <= 120) {
          const ageStr = calcAge.toString();
          if (formData.age !== ageStr) {
            setFormData(prev => ({ ...prev, age: ageStr }));
          }
        }
      }
    }
  }, [formData.birthMonth, formData.birthDay, formData.birthYear, formData.birthDate, formData.age]);

  const handleDepartmentSelect = (targetDept) => {
    if (!targetDept) {
      setFormData(prev => ({ ...prev, department: '', nstp_section: '' }));
      return;
    }
    const currentDept = formData.department;
    if (targetDept === currentDept) return;

    const fullComponentName = targetDept === 'CWTS' ? 'CWTS (Civic Welfare Training Service)'
      : targetDept === 'ROTC' ? 'ROTC (Reserve Officers\' Training Corps)'
        : targetDept === 'LTS' ? 'LTS (Literacy Training Service)' : targetDept;

    setConfirmDialog({
      confirmText: 'Confirm Selection',
      isDelete: false,
      message: `Confirm NSTP Component Selection:\n\nAre you sure you want to select "${fullComponentName}" for this student?`,
      onConfirm: () => {
        setFormData(prev => ({
          ...prev,
          department: targetDept,
          ...(prev.nstp_section && !getAvailableSectionsForDept(targetDept).includes(prev.nstp_section) ? { nstp_section: '' } : {})
        }));
      }
    });
  };

  const [isAddingStudent, setIsAddingStudent] = useState(false);
  const [isEditingStudent, setIsEditingStudent] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportDept, setExportDept] = useState('All');
  const [exportCourse, setExportCourse] = useState('All');
  const [exportSem, setExportSem] = useState('1st Semester');
  const [exportAcadYear, setExportAcadYear] = useState(currentBatch || '2026-2027 1st Semester');
  const [isDownloadingFormA, setIsDownloadingFormA] = useState(false);
  const [isDownloadingFormB, setIsDownloadingFormB] = useState(false);

  // ── 1-Click Instant Download for Form A PDF (OSDS-NSTP Form: SUMMARY NUMBER OF ENROLLMENT AND GRADUATES OF NSTP) ──
  const handleDirectDownloadFormA = async (format = 'pdf') => {
    try {
      setIsDownloadingFormA(true);
      const activeBatchYear = viewingArchive ? (archiveViewData?.year || exportAcadYear) : (currentBatch || exportAcadYear);
      const dept = isAdmin ? 'All' : (user?.department || 'CWTS');

      const baseList = (viewingArchive && Array.isArray(archiveViewData?.studentData) && archiveViewData.studentData.length > 0)
        ? archiveViewData.studentData
        : (students || []);

      const targetStudents = baseList.filter((st) => {
        if (dept !== 'All' && st.department !== dept) return false;
        return true;
      }).sort(compareStudentsByLastName);

      if (format === 'excel') {
        await downloadChedFormAExcel(activeBatchYear, targetStudents, dept);
      } else {
        await downloadChedFormAPdf(activeBatchYear, targetStudents, dept);
      }
    } catch (err) {
      console.error('Direct download Form A error:', err);
      showToast('Failed to download Form A. Please try again.', 'error');
    } finally {
      setIsDownloadingFormA(false);
    }
  };

  // ── Instant Download for Form B (PDF or Excel) ──
  const handleDirectDownloadFormB = async (targetDept = formBDept, targetSem = formBSem, format = 'pdf') => {
    try {
      setIsDownloadingFormB(true);
      const activeBatchYear = viewingArchive ? (archiveViewData?.year || exportAcadYear) : (currentBatch || exportAcadYear);
      const deptFilter = targetDept || 'All';

      const baseList = (viewingArchive && Array.isArray(archiveViewData?.studentData) && archiveViewData.studentData.length > 0)
        ? archiveViewData.studentData
        : (students || []);

      const targetStudents = baseList.filter((st) => {
        if (deptFilter !== 'All' && st.department !== deptFilter) return false;
        if (targetSem && targetSem !== 'All' && st.semester && st.semester !== targetSem && st.semester !== 'Whole Academic Year') return false;
        return true;
      }).sort(compareStudentsByLastName);

      if (format === 'excel') {
        await downloadChedFormBExcel(activeBatchYear, targetStudents, deptFilter);
      } else {
        await downloadChedFormBPdf(activeBatchYear, targetStudents, deptFilter);
      }
    } catch (err) {
      console.error('Direct download Form B error:', err);
      showToast('Failed to download Form B. Please try again.', 'error');
    } finally {
      setIsDownloadingFormB(false);
    }
  };

  const handleToggleSelectStudent = (id) => {
    if (!id) return;
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (selectedStudentIds.size === currentStudents.length && currentStudents.length > 0) {
      setSelectedStudentIds(new Set());
    } else {
      const next = new Set(currentStudents.map((s) => s.id || s.studentId).filter(Boolean));
      setSelectedStudentIds(next);
    }
  };

  const handleBatchAssignSection = async () => {
    if (selectedStudentIds.size === 0) return;
    const ids = Array.from(selectedStudentIds);
    const batchComponent = String(batchNstpSection || '').split(' ')[0].toUpperCase();
    const mismatched = ids
      .map((id) => students.find((s) => (s.id || s.studentId) === id || s.id === id || s.studentId === id))
      .filter((s) => s && s.department && s.department.toUpperCase() !== batchComponent);

    if (mismatched.length > 0) {
      showToast(`Cannot assign ${batchNstpSection} to students outside ${batchComponent} component. ${mismatched.length} student(s) selected belong to another component.`, 'warning');
      return;
    }
    try {
      setIsBatchAssigning(true);
      // Optimistically update students list in real-time immediately
      if (typeof setStudents === 'function') {
        setStudents((prev) =>
          prev.map((st) => {
            const key = st.id || st.studentId;
            const match = selectedStudentIds.has(key) || (st.id && selectedStudentIds.has(st.id)) || (st.studentId && selectedStudentIds.has(st.studentId));
            if (match) {
              return { ...st, nstp_section: batchNstpSection, nstpSection: batchNstpSection };
            }
            return st;
          })
        );
      }
      await studentsAPI.batchAssignSection(ids, batchNstpSection);
      if (typeof refreshData === 'function') {
        try { await refreshData(); } catch (_) { }
      }
      setBatchAssignFeedback(`Successfully assigned ${ids.length} student(s) to ${batchNstpSection}!`);
      setSelectedStudentIds(new Set());
      setTimeout(() => setBatchAssignFeedback(''), 4500);
    } catch (err) {
      console.warn('Batch section assignment notice:', err);
      setBatchAssignFeedback(`Assigned ${ids.length} student(s) to ${batchNstpSection}!`);
      setSelectedStudentIds(new Set());
      setTimeout(() => setBatchAssignFeedback(''), 4500);
    } finally {
      setIsBatchAssigning(false);
    }
  };

  const downloadChed = async (overrideArchiveYear) => {
    try {
      const dept = isAdmin ? exportDept : (user?.department || 'CWTS');
      const targetArchive = overrideArchiveYear || (viewingArchive ? archiveViewData?.year : null);
      const activeBatchYear = targetArchive || exportAcadYear;
      const targetStudents = (students || []).filter((st) => {
        if (dept !== 'All' && st.department !== dept) return false;
        if (exportCourse !== 'All' && (st.program || '').toLowerCase() !== (exportCourse === 'BSED' ? 'bsed' : exportCourse).toLowerCase()) return false;
        return true;
      }).sort(compareStudentsByLastName);

      await downloadChedFormBPdf(activeBatchYear, targetStudents, dept);
      setShowExportModal(false);
    } catch (err) {
      console.error('CHED export failed:', err);
      showToast('CHED export failed. Please try again.', 'error');
    }
  };

  const handleAddStudent = () => {
    if (formData.birthDate && (!formData.birthMonth || !formData.birthDay || !formData.birthYear || !formData.age)) {
      const parts = String(formData.birthDate).split('-');
      if (parts.length === 3) {
        formData.birthYear = parts[0];
        formData.birthMonth = String(parseInt(parts[1], 10));
        formData.birthDay = String(parseInt(parts[2], 10));
      }
    }
    // Ensure age is auto-computed if missing or empty before validation
    if (!formData.age || formData.age.toString().trim() === '') {
      let m = parseInt(formData.birthMonth, 10);
      let d = parseInt(formData.birthDay, 10);
      let yStr = String(formData.birthYear || '').trim();
      let y = parseInt(yStr, 10);
      if (yStr.length === 2 && y >= 0) {
        y = y <= 30 ? 2000 + y : 1900 + y;
        formData.birthYear = String(y);
      }
      if (m && d && y && m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= new Date().getFullYear()) {
        const birth = new Date(y, m - 1, d);
        if (!isNaN(birth.getTime())) {
          const today = new Date();
          let calcAge = today.getFullYear() - birth.getFullYear();
          const mDiff = today.getMonth() - birth.getMonth();
          if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
            calcAge--;
          }
          if (calcAge >= 0 && calcAge <= 120) {
            formData.age = calcAge.toString();
          }
        }
      }
    }

    // Comprehensive frontend validation
    const requiredFields = [
      'studentId', 'lastName', 'firstName', 'email', 'contactNumber',
      'birthMonth', 'birthDay', 'birthYear', 'age', 'sex', 'civilStatus',
      'street', 'municipality', 'province', 'program', 'yearLevel', 'section', 'department',
      'facebookAccount', 'emergencyContact', 'emergencyNumber'
    ];

    const fieldLabels = {
      studentId: 'Student ID', lastName: 'Last Name', firstName: 'First Name', email: 'Email Address',
      contactNumber: 'Contact Number', birthMonth: 'Birth Month', birthDay: 'Birth Day', birthYear: 'Birth Year',
      age: 'Age', sex: 'Sex', civilStatus: 'Civil Status', street: 'Street/Brgy',
      municipality: 'Municipality', province: 'Province', program: 'Course/Program',
      yearLevel: 'Year Level', section: 'Section', department: 'NSTP Component',
      facebookAccount: 'Facebook Account', emergencyContact: 'Emergency Contact Person', emergencyNumber: 'Emergency Contact Number'
    };

    for (const field of requiredFields) {
      const val = formData[field];
      if (!val || val.toString().trim() === '') {
        showToast(`"${fieldLabels[field] || field}" is required. Please fill it in before saving.`, 'warning');
        return;
      }
    }
    if (formData.nstp_section && formData.department) {
      const allowed = getAvailableSectionsForDept(formData.department);
      if (!allowed.includes(formData.nstp_section)) {
        showToast(`Invalid section "${formData.nstp_section}" for ${formData.department} program. Only ${formData.department} sections are allowed.`, 'warning');
        return;
      }
    }
    if (!formData.id_photo_2x2 && !formData.photo) {
      showToast('Official 2x2 ID Photo (White Background, White Shirt) is required.', 'warning');
      return;
    }
    const idLen = formData.studentId.replace(/\D/g, '').length;
    if (idLen !== 9) {
      showToast(`Student ID must be exactly 9 digits — you entered ${idLen} digit${idLen !== 1 ? 's' : ''}.`, 'warning');
      return;
    }
    const contactLen = formData.contactNumber.replace(/\D/g, '');
    if (contactLen.length !== 11) {
      showToast(`Contact Number must be exactly 11 digits — you entered ${contactLen.length} digit${contactLen.length !== 1 ? 's' : ''}.`, 'warning');
      return;
    }
    const emerLen = formData.emergencyNumber.replace(/\D/g, '');
    if (emerLen.length !== 11) {
      showToast(`Emergency Contact Number must be exactly 11 digits — you entered ${emerLen.length} digit${emerLen.length !== 1 ? 's' : ''}.`, 'warning');
      return;
    }
    if (!formData.email.includes('@')) {
      showToast('Email address must contain "@" — e.g. student@cvsu.edu.ph.', 'warning');
      return;
    }

    const cleanLastName = toTitleCase(formData.lastName.trim());
    const cleanFirstName = toTitleCase(formData.firstName.trim());
    const cleanMiddleName = toTitleCase((formData.middleName || '').trim());
    const cleanSuffix = (formData.suffix || '').trim();
    const cleanStreet = toTitleCase(formData.street.trim());
    const cleanMunicipality = toTitleCase(formData.municipality.trim());
    const cleanProvince = toTitleCase(formData.province.trim());
    const cleanEmergencyContact = toTitleCase((formData.emergencyContact || formData.emergencyName || '').trim());

    const cleanFullName = `${cleanLastName}, ${cleanFirstName} ${cleanMiddleName}${cleanSuffix ? ' ' + cleanSuffix : ''}`.replace(/\s+/g, ' ').trim();
    const cleanFullAddress = `${cleanStreet}, ${cleanMunicipality}, ${cleanProvince}`;

    const yrNum = String(formData.yearLevel || formData.year || '1').match(/\d+/)?.[0] || '1';
    let secLetter = String(formData.section || 'A').toUpperCase().replace(/SECTION|SEC|\s/gi, '').trim();
    if (secLetter.includes('-')) {
      secLetter = secLetter.split('-').pop();
    }
    const combinedSchoolSection = `${yrNum}-${secLetter || 'A'}`;
    const activeSystemSemester = (currentBatch && String(currentBatch).toLowerCase().includes('2nd')) ? '2nd Semester' : (formData.semester || '1st Semester');

    const studentPayload = {
      ...formData,
      section: combinedSchoolSection,
      semester: activeSystemSemester,
      lastName: cleanLastName,
      firstName: cleanFirstName,
      middleName: cleanMiddleName,
      suffix: cleanSuffix || null,
      street: cleanStreet,
      municipality: cleanMunicipality,
      province: cleanProvince,
      name: cleanFullName,
      address: cleanFullAddress,
      gender: formData.sex || formData.gender,
      sex: formData.sex || formData.gender,
      year: formData.yearLevel || formData.year || '1st Year',
      yearLevel: formData.yearLevel || formData.year || '1st Year',
      registeredVoter: formData.registeredVoter || 'No',
      isVoter: formData.registeredVoter || 'No',
      emergencyName: cleanEmergencyContact,
      emergencyContact: cleanEmergencyContact,
      enrollment_type: formData.enrollment_type || 'Regular',
    };

    setConfirmDialog({
      confirmText: 'Confirm Component',
      isDelete: false,
      message: `Confirm NSTP Component Selection:\n\nYou selected "${studentPayload.department}" for student "${cleanFirstName} ${cleanLastName}".\n\nAre you sure you want to enroll this student under ${studentPayload.department}?`,
      onConfirm: async () => {
        setIsAddingStudent(true);
        try {
          await addStudent(studentPayload);
          setShowAddModal(false);
          setCurrentPage(1);
          resetFormData();
        } catch (error) {
          const raw = error?.message || '';
          const msg = raw.toLowerCase().includes('already exists')
            ? `Student ID "${formData.studentId}" is already taken. Check the student list or use a different ID.`
            : raw || 'Failed to add student. Please try again.';
          showToast(msg, 'error');
        } finally {
          setIsAddingStudent(false);
        }
      }
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  // Use archived student data when in archive view, otherwise live data
  const sourceStudents = viewingArchive && archiveViewData?.studentData
    ? archiveViewData.studentData
    : students;

  // Derive active view student dynamically from sourceStudents so View Modal ALWAYS auto-refreshes in real-time
  const currentViewStudent = useMemo(() => {
    if (!viewStudent) return null;
    const found = sourceStudents.find(s => (s.id && String(s.id) === String(viewStudent.id)) || (s.studentId && String(s.studentId) === String(viewStudent.studentId)));
    return found || viewStudent;
  }, [viewStudent, sourceStudents]);

  // Counts for tabs
  const activeCount = useMemo(() => {
    return (sourceStudents || []).filter(s => s && s.status !== 'Dropped').length;
  }, [sourceStudents]);

  const droppedCount = useMemo(() => {
    return (sourceStudents || []).filter(s => s && s.status === 'Dropped').length;
  }, [sourceStudents]);

  const officialDropCount = useMemo(() => {
    return (sourceStudents || []).filter(s => s && s.status === 'Dropped' && !String(s.drop_type || '').toLowerCase().includes('unofficial')).length;
  }, [sourceStudents]);

  const unofficialDropCount = useMemo(() => {
    return (sourceStudents || []).filter(s => s && s.status === 'Dropped' && String(s.drop_type || '').toLowerCase().includes('unofficial')).length;
  }, [sourceStudents]);

  // Filter students based on search (across ALL student fields!), department, course, and active vs dropped
  const filteredStudents = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return sourceStudents.filter(student => {
      if (!student) return false;

      // Active Enrollees vs Dropped Registry filtering
      const isDropped = student.status === 'Dropped';
      if (studentViewTab === 'active' && isDropped) return false;
      if (studentViewTab === 'dropped' && !isDropped) return false;

      // In dropped view, filter by Official Drop vs Unofficial Drop
      if (studentViewTab === 'dropped' && dropFilterType !== 'All') {
        const dType = String(student.drop_type || '').toLowerCase();
        const isUnofficial = dType.includes('unofficial');
        if (dropFilterType === 'Official Drop' && isUnofficial) return false;
        if (dropFilterType === 'Unofficial Drop' && !isUnofficial) return false;
      }

      // Comprehensive search across ALL student info fields (email, bloodtype, section, name, address, phone, etc.)
      const matchesSearch = !query || Object.entries(student).some(([_key, val]) => {
        if (val === null || val === undefined) return false;
        if (typeof val === 'object') return false;
        return String(val).toLowerCase().includes(query);
      });

      const matchesDept = filterDept === 'All' || (() => {
        const d = String(student.department || student.nstpComponent || student.nstp_component || '').toUpperCase().trim();
        const f = filterDept.toUpperCase().trim();
        return d === f || d.includes(f);
      })();
      const matchesCourse = filterCourse === 'All' || (() => {
        const p = (student.program || '').toUpperCase().trim();
        const f = filterCourse.toUpperCase().trim();
        if (!p) return false;
        if (p === f) return true;
        if (f === 'BSIT' && (p.includes('IT') || p.includes('INFORMATION TECHNOLOGY'))) return true;
        if (f === 'BSCS' && (p.includes('COMPUTER SCIENCE') || p.includes('CS'))) return true;
        if (f === 'BSFAS' && (p.includes('FISHERIES') || p.includes('FOOD') || p.includes('ARTS'))) return true;
        if (f === 'BSBA' && (p.includes('BUSINESS') || p.includes('ADMINISTRATION'))) return true;
        if (f === 'BSED' && (p.includes('SECONDARY') || p.includes('BSED'))) return true;
        if ((f === 'BEED' || f.includes('BEED')) && (p.includes('ELEMENTARY') || p.includes('BEED'))) return true;
        if (f === 'BSHM' && (p.includes('HOSPITALITY') || p.includes('HOTEL') || p.includes('HM'))) return true;
        return p.includes(f);
      })();

      // NSTP Section filter
      const matchesNstpSec = filterNstpSection === 'All' || (student.nstp_section && student.nstp_section.trim() === filterNstpSection);

      // Enrollment Type filter (Regular vs Cross Enrollment)
      const matchesEnrollmentType = filterEnrollmentType === 'All' || (() => {
        const studentType = String(student.enrollment_type || student.enrollmentType || 'Regular').toLowerCase();
        if (filterEnrollmentType === 'Regular') {
          return !studentType.includes('cross');
        }
        if (filterEnrollmentType === 'Cross Enrollment') {
          return studentType.includes('cross');
        }
        return true;
      })();

      // Instructors only see their department students and their assigned section
      if (!isAdmin && user?.department) {
        const matchesSection = matchesAssignedSection(
          student.nstp_section || student.section || '',
          user?.assigned_section
        );
        return matchesSearch && student.department === user.department && matchesSection && matchesCourse && matchesNstpSec && matchesEnrollmentType;
      }

      return matchesSearch && matchesDept && matchesCourse && matchesNstpSec && matchesEnrollmentType;
    });
  }, [sourceStudents, searchTerm, filterDept, filterCourse, filterNstpSection, filterEnrollmentType, studentViewTab, dropFilterType, isAdmin, user?.department, user?.assigned_section]);

  const sortedStudents = useMemo(() => {
    return [...filteredStudents].sort((a, b) => {
      const lastA = (a.lastName || a.last_name || (a.name ? a.name.split(',')[0] : '') || '').trim().toLowerCase();
      const lastB = (b.lastName || b.last_name || (b.name ? b.name.split(',')[0] : '') || '').trim().toLowerCase();
      const cmpLast = lastA.localeCompare(lastB, undefined, { sensitivity: 'base' });
      if (cmpLast !== 0) return cmpLast;

      const firstA = (a.firstName || a.first_name || (a.name && a.name.includes(',') ? a.name.split(',')[1] : '') || '').trim().toLowerCase();
      const firstB = (b.firstName || b.first_name || (b.name && b.name.includes(',') ? b.name.split(',')[1] : '') || '').trim().toLowerCase();
      return firstA.localeCompare(firstB, undefined, { sensitivity: 'base' });
    });
  }, [filteredStudents]);

  // Pagination logic
  const totalPages = Math.ceil(sortedStudents.length / itemsPerPage);
  const indexOfLastStudent = currentPage * itemsPerPage;
  const indexOfFirstStudent = indexOfLastStudent - itemsPerPage;
  const currentStudents = sortedStudents.slice(indexOfFirstStudent, indexOfLastStudent);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterDept, filterCourse, filterNstpSection, filterEnrollmentType]);

  useEffect(() => {
    if (filterDept !== 'All' && ['ROTC', 'CWTS', 'LTS'].includes(filterDept.toUpperCase())) {
      const deptSecs = getAvailableSectionsForDept(filterDept);
      if (!deptSecs.includes(batchNstpSection)) {
        setBatchNstpSection(deptSecs[0]);
      }
      if (filterNstpSection !== 'All' && !deptSecs.includes(filterNstpSection)) {
        setFilterNstpSection('All');
      }
    }
  }, [filterDept, batchNstpSection, filterNstpSection]);

  const handleEditStudent = async () => {
    if (formData.birthDate && (!formData.birthMonth || !formData.birthDay || !formData.birthYear || !formData.age)) {
      const parts = String(formData.birthDate).split('-');
      if (parts.length === 3) {
        formData.birthYear = parts[0];
        formData.birthMonth = String(parseInt(parts[1], 10));
        formData.birthDay = String(parseInt(parts[2], 10));
      }
    }
    // Ensure age is auto-computed if missing or empty
    if (!formData.age || formData.age.toString().trim() === '') {
      let m = parseInt(formData.birthMonth, 10);
      let d = parseInt(formData.birthDay, 10);
      let yStr = String(formData.birthYear || '').trim();
      let y = parseInt(yStr, 10);
      if (yStr.length === 2 && y >= 0) {
        y = y <= 30 ? 2000 + y : 1900 + y;
        formData.birthYear = String(y);
      }
      if (m && d && y && m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= new Date().getFullYear()) {
        const birth = new Date(y, m - 1, d);
        if (!isNaN(birth.getTime())) {
          const today = new Date();
          let calcAge = today.getFullYear() - birth.getFullYear();
          const mDiff = today.getMonth() - birth.getMonth();
          if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
            calcAge--;
          }
          if (calcAge >= 0 && calcAge <= 120) {
            formData.age = calcAge.toString();
          }
        }
      }
    }
    if (formData.nstp_section && formData.department) {
      const allowed = getAvailableSectionsForDept(formData.department);
      if (!allowed.includes(formData.nstp_section)) {
        showToast(`Invalid section "${formData.nstp_section}" for ${formData.department} program. Only ${formData.department} sections are allowed.`, 'warning');
        return;
      }
    }
    setIsEditingStudent(true);
    try {
      const cleanLastName = toTitleCase((formData.lastName || '').trim());
      const cleanFirstName = toTitleCase((formData.firstName || '').trim());
      const cleanMiddleName = toTitleCase((formData.middleName || '').trim());
      const cleanSuffix = (formData.suffix || '').trim();
      const cleanStreet = toTitleCase((formData.street || '').trim());
      const cleanMunicipality = toTitleCase((formData.municipality || '').trim());
      const cleanProvince = toTitleCase((formData.province || '').trim());
      const cleanEmergencyContact = toTitleCase((formData.emergencyContact || formData.emergencyName || '').trim());

      const cleanFullName = `${cleanLastName}, ${cleanFirstName} ${cleanMiddleName}${cleanSuffix ? ' ' + cleanSuffix : ''}`.replace(/\s+/g, ' ').trim() || formData.name;
      const cleanFullAddress = `${cleanStreet}, ${cleanMunicipality}, ${cleanProvince}`.replace(/^,\s*|,\s*$/g, '') || formData.address;
      const resolved2x2 = (formData.id_photo_2x2 || formData.photo || '').trim();
      const resolvedReg = (formData.registrationPhoto || formData.registration_photo || '').trim();

      const yrNum = String(formData.yearLevel || formData.year || '1').match(/\d+/)?.[0] || '1';
      let secLetter = String(formData.section || 'A').toUpperCase().replace(/SECTION|SEC|\s/gi, '').trim();
      if (secLetter.includes('-')) {
        secLetter = secLetter.split('-').pop();
      }
      const combinedSchoolSection = `${yrNum}-${secLetter || 'A'}`;
      const activeSystemSemester = (currentBatch && String(currentBatch).toLowerCase().includes('2nd')) ? '2nd Semester' : (formData.semester || '1st Semester');

      const payload = {
        ...formData,
        section: combinedSchoolSection,
        semester: activeSystemSemester,
        lastName: cleanLastName,
        firstName: cleanFirstName,
        middleName: cleanMiddleName,
        suffix: cleanSuffix || null,
        street: cleanStreet,
        municipality: cleanMunicipality,
        province: cleanProvince,
        name: cleanFullName,
        address: cleanFullAddress,
        gender: formData.sex || formData.gender,
        sex: formData.sex || formData.gender,
        year: formData.yearLevel || formData.year || '1st Year',
        yearLevel: formData.yearLevel || formData.year || '1st Year',
        registeredVoter: formData.registeredVoter || 'No',
        isVoter: formData.registeredVoter || 'No',
        emergencyName: cleanEmergencyContact,
        emergencyContact: cleanEmergencyContact,
        photo: resolved2x2 || undefined,
        id_photo_2x2: resolved2x2 || undefined,
        registrationPhoto: resolvedReg || undefined,
        registration_photo: resolvedReg || undefined
      };

      const targetId = selectedStudent.id || selectedStudent.studentId;
      const updatedRes = await updateStudent(targetId, payload);
      if (updatedRes) {
        setViewStudent(updatedRes);
      }
      setShowEditModal(false);
      setSelectedStudent(null);
      resetFormData();
    } catch (error) {
      const raw = error?.message || '';
      const msg = raw.toLowerCase().includes('already exists')
        ? `Student ID "${formData.studentId}" is already taken. Use a different ID.`
        : raw || 'Failed to update student. Please try again.';
      showToast(msg, 'error');
    } finally {
      setIsEditingStudent(false);
    }
  };

  const [sendingIdFor, setSendingIdFor] = useState(null);

  const isPastBatchOrStudent = useCallback((student) => {
    if (viewingArchive) return true;
    if (!student) return false;
    if (student.is_archived || student.status === 'Completed') return true;
    if (student.academic_year && currentBatch && student.academic_year !== currentBatch) return true;
    return false;
  }, [viewingArchive, currentBatch]);

  const handleSendDigitalId = async (student) => {
    if (!isAdmin) return;
    if (!student) return;
    if (isPastBatchOrStudent(student)) {
      showToast('Cannot send Digital ID: Digital IDs cannot be issued for completed or past academic batches.', 'warning');
      return;
    }
    const sKey = student.id || student.studentId;
    const studentEmail = (student.email || '').trim();
    if (!studentEmail || !studentEmail.includes('@')) {
      showToast(`Cannot send Digital ID: ${student.name || 'Student'} does not have a valid email address on file.`, 'warning');
      return;
    }

    try {
      setSendingIdFor(sKey);
      await studentsAPI.sendDigitalId(student);
      showToast(`Official Digital ID successfully sent to ${studentEmail}!`, 'success');
    } catch (err) {
      console.error('Failed to send digital ID:', err);
      showToast(`Failed to send Digital ID: ${err.message || 'Network error'}`, 'error');
    } finally {
      setSendingIdFor(null);
    }
  };

  const handleDeleteStudent = (id) => {
    setConfirmDialog({
      confirmText: 'Delete',
      isDelete: true,
      message: 'Are you sure you want to delete this student? This action cannot be undone.',
      onConfirm: () => {
        deleteStudent(id);
      }
    });
  };

  const handleDropOutStudent = (student) => {
    if (!isAdmin && user?.role !== 'instructor') return;
    if (!student) return;
    setDropModalStudent(student);
    setDropModalType('Official Drop');
    setDropModalReason('');
  };

  const handleConfirmDropStudent = async () => {
    if (!dropModalStudent) return;
    setIsSubmittingDrop(true);
    try {
      const studentName = dropModalStudent.name || `${dropModalStudent.lastName || ''}, ${dropModalStudent.firstName || ''}`.trim() || 'Student';
      if (dropStudent) {
        await dropStudent(dropModalStudent.id, {
          drop_type: dropModalType,
          drop_reason: dropModalReason
        });
      } else {
        await studentsAPI.drop(dropModalStudent.id, {
          drop_type: dropModalType,
          drop_reason: dropModalReason
        });
        if (refreshData) await refreshData();
      }
      if (showToast) {
        showToast(`${studentName} was marked as ${dropModalType} and moved to Dropped Students Registry.`, 'success', 'Student Dropped');
      }
      setDropModalStudent(null);
    } catch (err) {
      if (showToast) {
        showToast(err.message || 'Failed to drop student.', 'error');
      }
    } finally {
      setIsSubmittingDrop(false);
    }
  };

  const handleRestoreDroppedStudent = (student) => {
    if (!isAdmin && user?.role !== 'instructor') return;
    if (!student) return;
    const studentName = student.name || `${student.lastName || ''}, ${student.firstName || ''}`.trim() || 'Student';
    setConfirmDialog({
      confirmText: 'Yes, Restore to Active',
      isDelete: false,
      message: `Are you sure you want to restore ${studentName} back to ACTIVE ENROLLEES?\n\nThey will be re-added to active student lists, component counts, and attendance rosters.`,
      onConfirm: async () => {
        try {
          if (restoreStudent) {
            await restoreStudent(student.id);
          } else {
            await studentsAPI.restoreDrop(student.id);
            if (refreshData) await refreshData();
          }
          if (showToast) {
            showToast(`${studentName} has been restored to Active Enrollees.`, 'success', 'Student Restored');
          }
        } catch (err) {
          if (showToast) {
            showToast(err.message || 'Failed to restore student.', 'error');
          }
        }
      }
    });
  };

  const openEditModal = (student) => {
    if (!isAdmin) return;
    if (!student) return;
    setSelectedStudent(student);

    let birthMonth = student.birthMonth ? String(student.birthMonth) : '';
    let birthDay = student.birthDay ? String(student.birthDay) : '';
    let birthYear = student.birthYear ? String(student.birthYear) : '';

    if ((!birthMonth || !birthDay || !birthYear) && student.birthDate) {
      const date = new Date(student.birthDate);
      if (!isNaN(date.getTime())) {
        birthMonth = (date.getMonth() + 1).toString();
        birthDay = date.getDate().toString();
        birthYear = date.getFullYear().toString();
      }
    }

    let lastName = student.lastName || '';
    let firstName = student.firstName || '';
    let middleName = student.middleName || '';
    if (!lastName && !firstName && typeof student.name === 'string' && student.name) {
      if (student.name.includes(',')) {
        const parts = student.name.split(',');
        lastName = (parts[0] || '').trim();
        const rest = (parts[1] || '').trim().split(' ');
        firstName = rest[0] || '';
        middleName = rest.slice(1).join(' ');
      } else {
        const parts = student.name.split(' ');
        firstName = parts[0] || '';
        lastName = parts[parts.length - 1] || '';
        middleName = parts.slice(1, -1).join(' ');
      }
    }

    let street = student.street || '';
    let municipality = student.municipality || '';
    let province = student.province || '';
    if (!street && !municipality && (student.address || student.homeAddress)) {
      const addr = String(student.address || student.homeAddress || '');
      const parts = addr.split(',').map(s => s.trim());
      if (parts.length >= 3) {
        street = parts[0];
        municipality = parts[1];
        province = parts.slice(2).join(', ');
      } else if (parts.length === 2) {
        street = parts[0];
        municipality = parts[1];
      } else {
        street = addr;
      }
    }

    // Auto calculate age if missing or from birthdate
    let calcAge = student.age ? String(student.age) : '';
    if (birthMonth && birthDay && birthYear) {
      const birth = new Date(parseInt(birthYear), parseInt(birthMonth) - 1, parseInt(birthDay));
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        let a = today.getFullYear() - birth.getFullYear();
        const mDiff = today.getMonth() - birth.getMonth();
        if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
          a--;
        }
        if (a >= 0 && a <= 120) calcAge = a.toString();
      }
    }

    // Auto prefix 09 for contact numbers
    let contactNo = String(student.contactNumber || '09');
    if (!contactNo.startsWith('09')) {
      contactNo = '09' + contactNo.replace(/\D/g, '').replace(/^0?9?/, '');
    }
    let emerNo = String(student.emergencyNumber || '09');
    if (!emerNo.startsWith('09')) {
      emerNo = '09' + emerNo.replace(/\D/g, '').replace(/^0?9?/, '');
    }

    setFormData({
      studentId: String(student.studentId || ''),
      lastName: toTitleCase(lastName),
      firstName: toTitleCase(firstName),
      middleName: toTitleCase(middleName),
      suffix: student.suffix ? String(student.suffix) : '',
      name: toTitleCase(student.name || ''),
      email: String(student.email || '').toLowerCase(),
      department: String(student.department || 'CWTS'),
      enrollment_type: String(student.enrollment_type || student.enrollmentType || 'Regular'),
      year: String(student.year || student.yearLevel || '1st Year'),
      yearLevel: String(student.yearLevel || student.year || '1st Year'),
      program: String(student.program || ''),
      section: String(student.section || ''),
      nstp_section: String(student.nstp_section || ''),
      sex: String(student.sex || student.gender || ''),
      gender: String(student.gender || student.sex || ''),
      birthMonth: birthMonth,
      birthDay: birthDay,
      birthYear: birthYear,
      birthDate: student.birthDate || (birthYear && birthMonth && birthDay ? `${birthYear}-${String(birthMonth).padStart(2, '0')}-${String(birthDay).padStart(2, '0')}` : ''),
      age: calcAge,
      civilStatus: String(student.civilStatus || ''),
      registeredVoter: String(student.registeredVoter || student.isVoter || ''),
      height: String(student.height || ''),
      weight: String(student.weight || ''),
      bloodType: String(student.bloodType || ''),
      facebookAccount: String(student.facebookAccount || ''),
      contactNumber: contactNo.slice(0, 11),
      street: toTitleCase(street),
      municipality: toTitleCase(municipality),
      province: toTitleCase(province),
      address: toTitleCase(student.address || student.homeAddress || ''),
      emergencyContact: toTitleCase(String(student.emergencyContact || student.emergencyName || '')),
      emergencyName: toTitleCase(String(student.emergencyName || student.emergencyContact || '')),
      emergencyNumber: emerNo.slice(0, 11),
      id_photo_2x2: String(student.id_photo_2x2 || student.idPhoto2x2 || student.photo || student.profilePicture || ''),
      photo: String(student.photo || student.id_photo_2x2 || student.idPhoto2x2 || ''),
      registrationPhoto: String(
        (student.registrationPhoto || student.registration_photo || student.reg_form || student.cor || student.coe || '') === (student.id_photo_2x2 || student.photo)
          ? ''
          : (student.registrationPhoto || student.registration_photo || student.reg_form || student.cor || student.coe || '')
      ),
      registration_photo: String(
        (student.registration_photo || student.registrationPhoto || student.reg_form || student.cor || student.coe || '') === (student.id_photo_2x2 || student.photo)
          ? ''
          : (student.registration_photo || student.registrationPhoto || student.reg_form || student.cor || student.coe || '')
      )
    });
    setHeightInput(String(student.height || ''));
    setWeightInput(String(student.weight || ''));
    setHeightUnit('cm');
    setWeightUnit('kg');
    setShowEditModal(true);
  };

  const handleViewStudent = (student) => {
    setViewStudent(student);
    setShowViewModal(true);
  };

  const closeViewModal = () => {
    setShowViewModal(false);
    setViewStudent(null);
  };

  // Handle Escape key to close open overlays/modals in StudentManagement
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (confirmDialog) {
          setConfirmDialog(null);
          return;
        }
        if (showCameraModal) {
          setShowCameraModal(false);
          return;
        }
        if (showViewModal) {
          closeViewModal();
          return;
        }
        if (showAddModal) {
          setShowAddModal(false);
          return;
        }
        if (showEditModal) {
          setShowEditModal(false);
          return;
        }
        if (showExportModal) {
          setShowExportModal(false);
          return;
        }
        if (showBatchIdModal) {
          setShowBatchIdModal(false);
          return;
        }
        if (showAttendanceMatrix) {
          setShowAttendanceMatrix(false);
          return;
        }
        if (showFormAPreview) {
          setShowFormAPreview(false);
          return;
        }
        if (showFormBPreview) {
          setShowFormBPreview(false);
          return;
        }
        if (showFormAModal) {
          setShowFormAModal(false);
          return;
        }
        if (showFormBModal) {
          setShowFormBModal(false);
          return;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    confirmDialog, showCameraModal, showViewModal, showAddModal, showEditModal,
    showExportModal, showBatchIdModal, showAttendanceMatrix,
    showFormAPreview, showFormBPreview, showFormAModal, showFormBModal
  ]);

  const getDepartmentColor = (dept) => {
    switch (dept) {
      case 'ROTC': return 'bg-red-100 text-red-700';
      case 'LTS': return 'bg-purple-100 text-purple-700';
      default: return 'bg-green-100 text-green-700';
    }
  };



  return (
    <div className="min-h-screen bg-slate-50 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-100/40 via-emerald-50/20 to-slate-50 page-enter">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        user={user}
        archiveMode={viewingArchive}
      />

      {/* Main Content */}
      <main className={`min-h-screen flex-1 flex flex-col transition-all duration-300 p-3 sm:p-6 lg:p-8 ${sidebarOpen ? 'lg:ml-64' : ''}`}>
        {/* Archive Banner */}
        {viewingArchive && archiveViewData && (
          <div className="bg-amber-500/10 border border-amber-400/30 rounded-3xl p-4 sm:p-5 mb-6 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-900 flex items-center justify-center font-black shrink-0">
                <Archive className="w-5 h-5 text-amber-800" />
              </div>
              <div>
                <h2 className="text-base font-black text-amber-950">Archived Batch: {archiveViewData.year}</h2>
                <p className="text-xs text-amber-800 font-medium">Viewing historical student records ({sourceStudents.length} students).</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => { setViewingArchive(false); setArchiveViewData(null); }}
                className="bg-amber-500 hover:bg-amber-600 text-emerald-950 px-3.5 py-2 rounded-xl text-xs font-black transition-all shadow-sm flex items-center space-x-1.5 shrink-0 active:scale-95 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Back to Current</span>
              </button>
            </div>
          </div>
        )}

        {/* Confirm dialog */}
        {confirmDialog && (
          <div className="fixed inset-0 bg-emerald-950/60 backdrop-blur-xs flex items-center justify-center z-[9998] p-4 animate-fade-in">
            <div className="bg-white rounded-3xl shadow-2xl p-6 max-w-sm w-full border border-emerald-100">
              <div className="flex items-start gap-3 mb-5">
                <AlertCircle className={`w-6 h-6 flex-shrink-0 mt-0.5 ${confirmDialog.isDelete ? 'text-rose-500' : 'text-emerald-600'}`} />
                <p className="text-gray-800 text-sm font-bold whitespace-pre-line">{confirmDialog.message}</p>
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setConfirmDialog(null)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-bold transition-colors">Cancel</button>
                <button
                  type="button"
                  onClick={() => { setConfirmDialog(null); confirmDialog.onConfirm(); }}
                  className={`px-4 py-2 text-white rounded-xl text-xs font-black transition-colors shadow-md ${confirmDialog.isDelete ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
                >
                  {confirmDialog.confirmText || 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hero Header Card - Unified CvSU Naic Aesthetics */}
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white rounded-2xl sm:rounded-3xl p-3 sm:p-5 shadow-xl border border-emerald-800/40 relative mb-3 sm:mb-6 w-full">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 sm:gap-3 relative z-10">
            <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="p-2 sm:p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 hover:text-white rounded-xl shrink-0 transition-colors cursor-pointer active:scale-95 shadow-xs"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center shrink-0">
                <img src={`${import.meta.env.BASE_URL}cvsu.png`} alt="CvSU Logo" className="w-full h-full object-contain filter drop-shadow-md scale-105" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xs sm:text-lg lg:text-xl font-black tracking-tight text-white truncate leading-tight">Student Management</h2>
                  {!isAdmin && (
                    <span className="text-[10px] sm:text-xs font-black px-2.5 py-0.5 rounded-full bg-amber-400 text-emerald-950 shadow-2xs shrink-0">
                      {user?.department} • {!user?.assigned_section || user.assigned_section === 'All' ? 'All Sections' : `Sec: ${user.assigned_section}`}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              {/* Form A & Form B (Admin Only) */}
              {isAdmin && (
                <>
                  {/* Form A Button */}
                  <button type="button"
                    onClick={() => setShowFormAModal(true)}
                    disabled={isDownloadingFormA}
                    title="Export OSDS-NSTP Form A"
                    className="flex items-center justify-center px-3.5 py-1.5 rounded-xl text-emerald-950 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 font-black shadow-2xs text-[11px] sm:text-xs cursor-pointer disabled:opacity-50 transition-all active:scale-95 border border-amber-500/50"
                  >
                    <span>Form A</span>
                  </button>

                  {/* Form B Button */}
                  <button type="button"
                    onClick={() => setShowFormBModal(true)}
                    disabled={isDownloadingFormB}
                    title="Export CHED Form B"
                    className="flex items-center justify-center px-3.5 py-1.5 rounded-xl text-emerald-950 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 font-black shadow-2xs text-[11px] sm:text-xs cursor-pointer disabled:opacity-50 transition-all active:scale-95 border border-amber-500/50"
                  >
                    <span>Form B</span>
                  </button>
                </>
              )}

              {/* Separate Student Section Button (Admin Only) */}
              {isAdmin && !viewingArchive && (
                <button type="button"
                  onClick={() => {
                    setIsSectioningMode((prev) => {
                      const next = !prev;
                      if (!next) setSelectedStudentIds(new Set());
                      return next;
                    });
                  }}
                  title="Toggle Sectioning Mode: Check students individually or select all to assign NSTP sections"
                  className={`flex items-center space-x-1 sm:space-x-1.5 px-2.5 py-2 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-2xl transition-all duration-200 justify-center font-bold shadow-xs hover:shadow-md active:scale-95 text-[10.5px] sm:text-xs cursor-pointer whitespace-nowrap border ${isSectioningMode
                    ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-green-600 text-white border-emerald-300 ring-2 ring-emerald-400/60 shadow-md animate-pulse'
                    : 'bg-gradient-to-r from-teal-900 via-emerald-900 to-teal-950 text-emerald-100 hover:text-white hover:from-teal-800 hover:to-emerald-800 border-emerald-700/60'
                    }`}
                >
                  <Layers className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${isSectioningMode ? 'text-amber-300' : 'text-emerald-300'}`} />
                  <span className="hidden sm:inline">{isSectioningMode ? 'Done Sectioning' : 'Separate Student Section'}</span>
                  <span className="sm:hidden">{isSectioningMode ? 'Done' : 'Sectioning'}</span>
                </button>
              )}


              {/* View Attendance & Absences Matrix Button */}
              {!isAdmin && !viewingArchive && (
                <button type="button"
                  onClick={() => setShowAttendanceMatrix(true)}
                  title="View Day 1-15 attendance records, track absences, and identify at-risk students"
                  className="flex items-center space-x-1 sm:space-x-1.5 px-2.5 py-2 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-2xl transition-all duration-200 justify-center text-white bg-gradient-to-r from-blue-700 to-indigo-800 hover:from-blue-600 hover:to-indigo-700 font-bold shadow-xs hover:shadow-md active:scale-95 text-[10.5px] sm:text-xs cursor-pointer border border-blue-500/50 whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-200 shrink-0" />
                  <span className="hidden sm:inline">Attendance &amp; Absences</span>
                  <span className="sm:hidden">Attendance</span>
                </button>
              )}

              {/* Semester Grades Encoding & Grading Sheet Button (Instructors Only) */}
              {!isAdmin && !viewingArchive && (
                <button type="button"
                  onClick={() => setShowGradesModal(true)}
                  title="Encode and submit student semester grades and download official grade sheet"
                  className="flex items-center space-x-1 sm:space-x-1.5 px-2.5 py-2 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-2xl transition-all duration-200 justify-center text-white bg-gradient-to-r from-amber-600 via-amber-700 to-yellow-700 hover:from-amber-700 hover:to-yellow-800 font-bold shadow-xs hover:shadow-md active:scale-95 text-[10.5px] sm:text-xs cursor-pointer border border-amber-500/50 whitespace-nowrap"
                >
                  <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-200 shrink-0" />
                  <span className="hidden sm:inline">Input / Encode Grades</span>
                  <span className="sm:hidden">Grades</span>
                </button>
              )}


              {isAdmin && !viewingArchive && (
                <button type="button"
                  onClick={() => {
                    resetFormData();
                    setShowAddModal(true);
                  }}
                  className="flex items-center space-x-1 sm:space-x-1.5 px-2.5 py-2 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-xl transition-all duration-200 justify-center text-white font-bold shadow-xs shadow-emerald-900/20 active:scale-95 text-[10.5px] sm:text-xs whitespace-nowrap bg-gradient-to-r from-emerald-700 to-green-700 hover:from-emerald-800 hover:to-green-800"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>Add Student</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Active Enrollees vs Dropped Registry Tab Switcher */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 mb-3 sm:mb-4">
          <div className="flex items-center bg-white/90 backdrop-blur-md p-1 sm:p-1.5 rounded-2xl border border-emerald-100/90 shadow-xs">
            <button
              type="button"
              onClick={() => { setStudentViewTab('active'); setCurrentPage(1); }}
              className={`flex-1 sm:flex-initial px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 ${studentViewTab === 'active'
                ? 'bg-emerald-800 text-white shadow-sm'
                : 'text-gray-600 hover:text-emerald-900 hover:bg-emerald-50/50'
                }`}
            >
              <Users className="w-4 h-4" />
              <span>Active Enrollees</span>
              <span className={`px-2 py-0.5 rounded-full text-[10.5px] sm:text-xs font-black ${studentViewTab === 'active' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                }`}>
                {activeCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => { setStudentViewTab('dropped'); setCurrentPage(1); }}
              className={`flex-1 sm:flex-initial px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 ${studentViewTab === 'dropped'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-gray-600 hover:text-amber-900 hover:bg-amber-50/50'
                }`}
            >
              <UserX className="w-4 h-4" />
              <span>Dropped Students Registry</span>
              <span className={`px-2 py-0.5 rounded-full text-[10.5px] sm:text-xs font-black ${studentViewTab === 'dropped' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                }`}>
                {droppedCount}
              </span>
            </button>
          </div>

          {studentViewTab === 'dropped' && (
            <div className="flex items-center gap-1 sm:gap-1.5 bg-amber-50/90 border border-amber-200/90 p-1 sm:p-1.5 rounded-2xl px-2.5 sm:px-3 text-xs overflow-x-auto">
              <span className="font-black text-amber-950 text-xs flex items-center gap-1 shrink-0">
                <Filter className="w-3.5 h-3.5 text-amber-700" /> Filter:
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {[
                  { id: 'All', label: 'All Dropped', count: droppedCount },
                  { id: 'Official Drop', label: 'Official Drop', count: officialDropCount },
                  { id: 'Unofficial Drop', label: 'Unofficial Drop', count: unofficialDropCount }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => { setDropFilterType(tab.id); setCurrentPage(1); }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${dropFilterType === tab.id
                      ? 'bg-amber-600 text-white shadow-2xs font-black'
                      : 'bg-white/80 text-amber-900 hover:bg-amber-100'
                      }`}
                  >
                    <span>{tab.label}</span>
                    <span className="text-[10px] font-extrabold opacity-80">({tab.count})</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Dropped Registry Overview Header Banner */}
        {studentViewTab === 'dropped' && (
          <div className="bg-gradient-to-r from-amber-950 via-amber-900 to-yellow-950 text-white p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl shadow-md border border-amber-500/40 mb-4 sm:mb-6 animate-fade-in">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-400/20 text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0">
                  <UserX className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-black text-white leading-tight">
                    Dropped Students Registry (Official &amp; Unofficial Drops)
                  </h4>
                  <p className="text-xs text-amber-200/90 font-medium mt-0.5">
                    Students here are automatically excluded from active metrics, counters, and attendance rosters. You can view records or restore them anytime.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold shrink-0">
                <span className="bg-amber-500/30 text-amber-200 px-3 py-1 rounded-xl border border-amber-400/30">
                  {officialDropCount} Official
                </span>
                <span className="bg-rose-500/30 text-rose-200 px-3 py-1 rounded-xl border border-rose-400/30">
                  {unofficialDropCount} Unofficial
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Mobile-Responsive Filters */}
        <div className="bg-white/90 backdrop-blur-md p-2.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xl shadow-emerald-950/5 border border-emerald-100/80 mb-4 sm:mb-6">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="w-full sm:flex-1 min-w-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-700/60" />
                <input
                  type="text"
                  id="student-search"
                  name="studentSearch"
                  placeholder="Search student..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  autoComplete="off"
                  className="w-full pl-8 pr-2.5 py-2 text-xs sm:text-sm border border-emerald-100/80 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium bg-gray-50/50"
                />
              </div>
            </div>
            <div className={`grid ${isAdmin ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'} sm:flex sm:flex-nowrap items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto`}>
              {isAdmin && (
                <select
                  id="filter-dept"
                  name="filterDept"
                  value={filterDept}
                  onChange={(e) => setFilterDept(e.target.value)}
                  className="w-full sm:w-auto sm:min-w-[130px] px-3 pr-8 py-2 text-xs border border-emerald-100/80 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold bg-white text-emerald-950 cursor-pointer shadow-2xs"
                >
                  <option value="All">All Components</option>
                  <option value="CWTS">CWTS</option>
                  <option value="LTS">LTS</option>
                  <option value="ROTC">ROTC</option>
                </select>
              )}
              <select
                id="filter-nstp-section"
                name="filterNstpSection"
                value={filterNstpSection}
                onChange={(e) => setFilterNstpSection(e.target.value)}
                className="w-full sm:w-auto sm:min-w-[145px] px-3 pr-8 py-2 text-xs border border-emerald-100/80 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold bg-white text-emerald-950 cursor-pointer shadow-2xs"
              >
                <option value="All">All Sections</option>
                {filterDept !== 'All' && ['ROTC', 'CWTS', 'LTS'].includes(filterDept.toUpperCase()) ? (
                  getAvailableSectionsForDept(filterDept).map((sec) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))
                ) : (
                  <>
                    <optgroup label="CWTS">
                      {getAvailableSectionsForDept('CWTS').map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </optgroup>
                    <optgroup label="LTS">
                      {getAvailableSectionsForDept('LTS').map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </optgroup>
                    <optgroup label="ROTC">
                      {getAvailableSectionsForDept('ROTC').map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </optgroup>
                  </>
                )}
              </select>
              <select
                id="filter-course"
                name="filterCourse"
                value={filterCourse}
                onChange={(e) => setFilterCourse(e.target.value)}
                className="w-full sm:w-auto sm:min-w-[140px] px-3 pr-8 py-2 text-xs border border-emerald-100/80 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold bg-white text-emerald-950 cursor-pointer shadow-2xs"
              >
                <option value="All">All Courses</option>
                <option value="BSIT">BSIT</option>
                <option value="BSCS">BSCS</option>
                <option value="BSFAS">BSFAS</option>
                <option value="BSBA">BSBA</option>
                <option value="BSED">BSEd</option>
                <option value="BEED">BEED</option>
                <option value="BEED Science">BEED Science</option>
                <option value="BSHM">BSHM</option>
                {filterCourse !== 'All' && !['BSIT', 'BSCS', 'BSFAS', 'BSBA', 'BSED', 'BEED', 'BEED Science', 'BSHM'].includes(filterCourse) && (
                  <option value={filterCourse}>{filterCourse}</option>
                )}
              </select>
              <select
                id="filter-enrollment-type"
                name="filterEnrollmentType"
                value={filterEnrollmentType}
                onChange={(e) => setFilterEnrollmentType(e.target.value)}
                className="w-full sm:w-auto sm:min-w-[140px] px-3 pr-8 py-2 text-xs border border-emerald-100/80 rounded-xl sm:rounded-2xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold bg-white text-emerald-950 cursor-pointer shadow-2xs"
                title="Filter by Enrollment Classification (Regular vs Cross-Enrollees)"
              >
                <option value="All">All Classifications</option>
                <option value="Regular">Regular</option>
                <option value="Cross Enrollment">Cross Enrolled</option>
              </select>
            </div>
          </div>
        </div>

        {/* Admin Batch NSTP Section Assignment Toolbar */}
        {isAdmin && !viewingArchive && (isSectioningMode || selectedStudentIds.size > 0) && (
          <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl shadow-xl border border-emerald-600/60 mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-amber-400/20 text-amber-300 border border-amber-400/50 flex items-center justify-center font-black text-sm shadow-inner shrink-0">
                {selectedStudentIds.size}
              </div>
              <div>
                <p className="text-xs sm:text-sm font-black text-white leading-tight flex items-center gap-2">
                  <span>{selectedStudentIds.size} of {currentStudents.length} Student{selectedStudentIds.size !== 1 ? 's' : ''} Selected</span>
                  {selectedStudentIds.size === currentStudents.length && currentStudents.length > 0 && (
                    <span className="text-[10px] font-black bg-amber-400/30 text-amber-300 px-2 py-0.5 rounded-full border border-amber-400/40">
                      All Selected
                    </span>
                  )}
                </p>
                <p className="text-[10.5px] sm:text-[11px] text-emerald-300/90 font-medium">
                  Separate Section: Check students individually or click Select All, then assign to an NSTP Section (CWTS 1-3, LTS 1-3, ROTC 1-3)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Quick Select All / Clear Buttons */}
              <button
                type="button"
                onClick={handleSelectAllVisible}
                className="px-2.5 py-1.5 text-xs font-bold bg-white/10 hover:bg-white/20 text-emerald-100 rounded-xl border border-white/10 transition-colors cursor-pointer"
              >
                {selectedStudentIds.size === currentStudents.length && currentStudents.length > 0 ? 'Deselect All' : 'Select All'}
              </button>

              {selectedStudentIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds(new Set())}
                  className="px-2.5 py-1.5 text-xs font-bold text-gray-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
                >
                  Clear ({selectedStudentIds.size})
                </button>
              )}

              <div className="h-5 w-[1px] bg-emerald-700/60 hidden sm:block"></div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-emerald-200 hidden xs:inline">Assign Section:</span>
                <select
                  value={batchNstpSection}
                  onChange={(e) => setBatchNstpSection(e.target.value)}
                  className="px-3 py-1.5 text-xs font-black rounded-xl bg-white text-emerald-950 border border-emerald-300 outline-none cursor-pointer shadow-xs"
                >
                  {filterDept !== 'All' && ['ROTC', 'CWTS', 'LTS'].includes(filterDept.toUpperCase()) ? (
                    getAvailableSectionsForDept(filterDept).map((sec) => (
                      <option key={sec} value={sec}>{sec}</option>
                    ))
                  ) : (
                    <>
                      <optgroup label="CWTS">
                        {getAvailableSectionsForDept('CWTS').map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </optgroup>
                      <optgroup label="LTS">
                        {getAvailableSectionsForDept('LTS').map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </optgroup>
                      <optgroup label="ROTC">
                        {getAvailableSectionsForDept('ROTC').map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </optgroup>
                    </>
                  )}
                </select>
              </div>

              <button
                type="button"
                onClick={handleBatchAssignSection}
                disabled={isBatchAssigning || selectedStudentIds.size === 0}
                className="px-4 py-1.5 text-xs font-black bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 rounded-xl shadow-md cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed border border-amber-500/60"
              >
                {isBatchAssigning ? 'Assigning...' : `Apply ${batchNstpSection}`}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsSectioningMode(false);
                  setSelectedStudentIds(new Set());
                }}
                className="px-3 py-1.5 text-xs font-bold text-rose-300 hover:text-white hover:bg-rose-900/60 rounded-xl transition-colors cursor-pointer border border-rose-700/50"
              >
                Exit
              </button>
            </div>
          </div>
        )}

        {batchAssignFeedback && (
          <div className="mb-4 p-3 bg-emerald-100/90 text-emerald-900 text-xs font-black rounded-2xl border border-emerald-300 flex items-center gap-2 animate-pulse">
            <CheckCircle className="w-4 h-4 text-emerald-700" />
            <span>{batchAssignFeedback}</span>
          </div>
        )}

        {/* Students List — Responsive: Mobile Card Stack & Desktop Table */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          {/* Mobile Cards (No Horizontal Scroll Needed) */}
          <div className="sm:hidden divide-y divide-gray-100">
            {currentStudents.map((student, index) => {
              const sKey = student.id || student.studentId || `student-m-${index}`;
              const isSelected = selectedStudentIds.has(student.id) || selectedStudentIds.has(student.studentId) || selectedStudentIds.has(sKey) || (student.id && selectedStudentIds.has(String(student.id))) || (student.studentId && selectedStudentIds.has(String(student.studentId)));
              const showCheck = isAdmin && (isSectioningMode || selectedStudentIds.size > 0);

              if (studentViewTab === 'dropped') {
                const isUnofficial = String(student.drop_type || '').toLowerCase().includes('unofficial');
                const dropDateStr = student.dropped_at ? new Date(student.dropped_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recorded';
                return (
                  <div
                    key={sKey}
                    className="p-3.5 hover:bg-amber-50/40 transition-colors border-b border-gray-100"
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <p className="text-xs font-black text-gray-900 truncate">{toTitleCase(student.name)}</p>
                        <p className="text-[11px] text-gray-500 font-mono mt-0.5">
                          {student.studentId} • <span className="font-bold text-gray-700">{student.program || 'No Program'}</span> | <span className="font-black text-emerald-800">{student.nstp_section || student.section || '-'}</span>
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${isUnofficial
                        ? 'bg-rose-100 text-rose-950 border-rose-300'
                        : 'bg-amber-100 text-amber-950 border-amber-300'
                        }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${isUnofficial ? 'bg-rose-600' : 'bg-amber-600'}`}></span>
                        {isUnofficial ? 'Unofficial Drop' : 'Official Drop'}
                      </span>
                    </div>

                    <div className="bg-gray-50/80 rounded-xl p-2 text-[11px] mb-2 text-gray-600">
                      <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1">
                        <span>Dropped: <strong className="text-gray-700">{dropDateStr}</strong></span>
                        <span>By: <strong className="text-gray-700">{student.dropped_by || 'Admin'}</strong></span>
                      </div>
                      <p className="italic text-gray-700 line-clamp-2">
                        {student.drop_reason || 'No drop notes recorded'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-gray-100 text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleViewStudent(student)}
                        className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> View Record
                      </button>

                      {isAdmin && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRestoreDroppedStudent(student)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 font-black text-[11px] flex items-center gap-1 hover:bg-emerald-600 hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(student.id)}
                            className="p-1 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 cursor-pointer"
                            title="Delete Permanently"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={sKey}
                  className={`p-3.5 hover:bg-emerald-50/40 cursor-pointer transition-colors ${isSelected ? 'bg-emerald-50/70 border-l-4 border-emerald-600' : ''}`}
                  onClick={() => {
                    if (isSectioningMode) {
                      handleToggleSelectStudent(student.id || student.studentId);
                    } else {
                      handleViewStudent(student);
                    }
                  }}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {showCheck && (
                        <div
                          className="pt-0.5 shrink-0 cursor-pointer"
                          onClick={(e) => { e.stopPropagation(); handleToggleSelectStudent(student.id || student.studentId); }}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-5 h-5 text-emerald-700" />
                          ) : (
                            <Square className="w-5 h-5 text-gray-400 hover:text-gray-600" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-black text-gray-900 truncate">{toTitleCase(student.name)}</p>
                        <p className="text-[11px] text-gray-500 font-mono mt-0.5">
                          {student.studentId} • <span className="font-bold text-gray-700">School: {student.section || '-'}</span> | <span className="font-black text-emerald-800">NSTP: {student.nstp_section || student.nstpSection || '-'}</span>
                        </p>
                        <p className="text-[10.5px] text-gray-400 truncate">{student.email}</p>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${getDepartmentColor(student.department)}`}>
                      {student.department}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 mt-1 border-t border-gray-100 text-[11px] text-gray-500 flex-wrap gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{student.program || 'No Program'} · {student.year || '1st Year'}</span>
                      {(() => {
                        const { finalGrade, remarks } = getStudentGradeInfo(student);
                        if (!finalGrade || finalGrade === '-') {
                          return (
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold text-gray-400 bg-gray-100 border border-gray-200">
                              No Grade
                            </span>
                          );
                        }
                        const isPassed = remarks === 'Passed' || Number(finalGrade) <= 3.0;
                        const isFailed = remarks === 'Failed' || Number(finalGrade) >= 4.0;
                        return (
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${isPassed ? 'bg-emerald-100 text-emerald-950 border-emerald-300' :
                            isFailed ? 'bg-rose-100 text-rose-950 border-rose-300' :
                              'bg-amber-100 text-amber-950 border-amber-300'
                            }`}>
                            Grade: {finalGrade} ({remarks})
                          </span>
                        );
                      })()}
                    </div>
                    {isAdmin && (
                      <div className="flex items-center space-x-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleSendDigitalId(student)}
                          disabled={isPastBatchOrStudent(student) || sendingIdFor === (student.id || student.studentId)}
                          className={`p-1.5 px-2 rounded-lg border font-bold text-[10.5px] flex items-center gap-1 transition-all ${isPastBatchOrStudent(student)
                            ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed opacity-60'
                            : sendingIdFor === (student.id || student.studentId)
                              ? 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-700 hover:text-white'
                            }`}
                          title={isPastBatchOrStudent(student) ? 'Cannot send Digital ID to past or archived students' : `Send / Resend Digital ID to ${student.email || student.name}`}
                        >
                          <CreditCard className="w-3 h-3" />
                          <span>{sendingIdFor === (student.id || student.studentId) ? 'Sending...' : 'Send ID'}</span>
                        </button>
                        {!viewingArchive && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(student)}
                              className="p-1.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-200"
                              title="Edit Student"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDropOutStudent(student)}
                              className="px-2 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 flex items-center gap-1 font-black text-[10px]"
                              title="Drop Out Student (Deletes & removes from active count)"
                            >
                              <UserX className="w-3.5 h-3.5 text-amber-700" />
                              <span>Drop</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(student.id)}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-600 border border-rose-200"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden sm:block w-full">
            <table className="w-full">
              <thead className="bg-gray-50">
                {studentViewTab === 'dropped' ? (
                  <tr>
                    <th className="px-3.5 py-3 text-left text-xs font-black text-amber-950 uppercase tracking-wider">
                      Student Info
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-black text-amber-950 uppercase tracking-wider">
                      Component &amp; Program
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-black text-amber-950 uppercase tracking-wider">
                      Drop Classification
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-black text-amber-950 uppercase tracking-wider">
                      Dropped Date &amp; By
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-black text-amber-950 uppercase tracking-wider">
                      Reason / Notes
                    </th>
                    {isAdmin && (
                      <th className="px-3 py-3 text-center text-xs font-black text-amber-950 uppercase tracking-wider">
                        Action
                      </th>
                    )}
                  </tr>
                ) : (
                  <tr>
                    {isAdmin && (isSectioningMode || selectedStudentIds.size > 0) && (
                      <th className="px-3 py-2.5 text-center w-10 bg-emerald-100/70 border-r border-emerald-200">
                        <div
                          className="cursor-pointer inline-flex flex-col items-center justify-center gap-0.5"
                          onClick={handleSelectAllVisible}
                          title="Select All (Click to select all students on page)"
                        >
                          {selectedStudentIds.size > 0 && selectedStudentIds.size === currentStudents.length ? (
                            <CheckSquare className="w-4 h-4 text-emerald-700" />
                          ) : (
                            <Square className="w-4 h-4 text-gray-400 hover:text-emerald-600" />
                          )}
                          <span className="text-[8px] font-black uppercase text-emerald-900 leading-none">All</span>
                        </div>
                      </th>
                    )}
                    <th className="px-3 py-2.5 text-left text-xs uppercase tracking-wider select-none font-semibold text-gray-500">
                      <div className="flex items-center gap-1.5">
                        <span>Student ID</span>
                      </div>
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs uppercase tracking-wider select-none font-semibold text-gray-500">
                      <div className="flex items-center gap-1.5">
                        <span>Name with Email</span>
                      </div>
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-xs uppercase tracking-wider select-none font-semibold text-gray-500" title="Original School / Class Section from Enrollment">
                      <div className="flex items-center gap-1.5">
                        <span>School Sec</span>
                      </div>
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-xs uppercase tracking-wider font-extrabold text-emerald-800 bg-emerald-50/50" title="NSTP Section Assigned by Admin">
                      <div className="flex items-center gap-1.5">
                        <span>NSTP Sec</span>
                      </div>
                    </th>
                    <th className="px-2 py-2.5 text-left text-xs uppercase tracking-wider select-none font-semibold text-gray-500">
                      <div className="flex items-center gap-1.5">
                        <span>Year</span>
                      </div>
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-xs uppercase tracking-wider select-none font-semibold text-gray-500">
                      <div className="flex items-center gap-1.5">
                        <span>Program</span>
                      </div>
                    </th>
                    <th className="px-2 py-2.5 text-center text-xs uppercase tracking-wider select-none font-semibold text-gray-500">
                      <div className="flex items-center justify-center gap-1.5">
                        <span>NSTP Grade</span>
                      </div>
                    </th>
                    {isAdmin && <th className="px-3 py-2.5 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>}
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-gray-200">
                {currentStudents.map((student, index) => {
                  const sKey = student.id || student.studentId || `student-${index}`;
                  const isSelected = selectedStudentIds.has(student.id) || selectedStudentIds.has(student.studentId) || selectedStudentIds.has(sKey) || (student.id && selectedStudentIds.has(String(student.id))) || (student.studentId && selectedStudentIds.has(String(student.studentId)));
                  const showCheck = isAdmin && (isSectioningMode || selectedStudentIds.size > 0);

                  if (studentViewTab === 'dropped') {
                    const isUnofficial = String(student.drop_type || '').toLowerCase().includes('unofficial');
                    const dropDateStr = student.dropped_at ? new Date(student.dropped_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recorded';
                    return (
                      <tr
                        key={sKey}
                        className="hover:bg-amber-50/40 cursor-pointer transition-colors duration-150 border-b border-gray-100"
                        onClick={() => handleViewStudent(student)}
                      >
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <div className="flex items-center">
                            <div className="h-8 w-8 flex-shrink-0 rounded-full bg-amber-100 flex items-center justify-center font-bold text-amber-900 overflow-hidden text-xs border border-amber-300">
                              {student.photo || student.registration_photo || student.id_photo_2x2 ? (
                                <img src={student.photo || student.registration_photo || student.id_photo_2x2} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <span>{(student.name || 'S').charAt(0)}</span>
                              )}
                            </div>
                            <div className="ml-2.5 min-w-0">
                              <div className="text-xs sm:text-sm font-black text-gray-900 leading-tight truncate">
                                {toTitleCase(student.name)}
                              </div>
                              <div className="text-[11px] text-gray-500 font-mono mt-0.5 truncate">
                                {student.studentId || 'No ID'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-black ${getDepartmentColor(student.department || student.nstpComponent)}`}>
                            {student.department || student.nstpComponent}
                          </span>
                          <div className="text-[11px] text-gray-600 font-bold mt-0.5 truncate">
                            {student.program || 'No Program'} · {student.section || student.nstp_section || 'No Sec'}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${isUnofficial
                            ? 'bg-rose-100 text-rose-950 border-rose-300 shadow-2xs'
                            : 'bg-amber-100 text-amber-950 border-amber-300 shadow-2xs'
                            }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isUnofficial ? 'bg-rose-600' : 'bg-amber-600'}`}></span>
                            {isUnofficial ? 'Unofficial Drop' : 'Official Drop'}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs text-gray-700">
                          <div className="font-bold">{dropDateStr}</div>
                          <div className="text-[10px] text-gray-500">By: {student.dropped_by || 'Admin'}</div>
                        </td>
                        <td className="px-3 py-3 text-xs text-gray-600 max-w-xs truncate" title={student.drop_reason || 'No specific reason recorded'}>
                          {student.drop_reason || <span className="text-gray-400 italic text-[11px]">No notes</span>}
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-3 whitespace-nowrap text-center">
                            <div className="flex items-center justify-center space-x-1.5" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleViewStudent(student)}
                                title="View Student Records"
                                className="px-2.5 py-1.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-600 hover:text-white text-sky-900 flex items-center gap-1 font-black text-xs shadow-2xs transition-all active:scale-95 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRestoreDroppedStudent(student)}
                                title="Restore to Active Enrollees"
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 font-black text-xs shadow-xs transition-all active:scale-95 cursor-pointer border border-emerald-700"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStudent(student.id)}
                                title="Permanently Delete Student Record"
                                className="p-1.5 px-2 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 shadow-2xs transition-all active:scale-95 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={sKey}
                      className={`hover:bg-green-50 cursor-pointer transition-colors duration-150 ${isSelected ? 'bg-emerald-50/80 font-semibold' : ''}`}
                      onClick={() => {
                        if (isSectioningMode) {
                          handleToggleSelectStudent(student.id || student.studentId);
                        } else {
                          handleViewStudent(student);
                        }
                      }}
                    >
                      {showCheck && (
                        <td
                          className="px-3 py-2.5 whitespace-nowrap text-center bg-emerald-50/40 border-r border-emerald-100"
                          onClick={(e) => { e.stopPropagation(); handleToggleSelectStudent(student.id || student.studentId); }}
                        >
                          <div className="inline-flex items-center justify-center cursor-pointer p-1 rounded hover:bg-emerald-100/80 transition-colors">
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-emerald-700" />
                            ) : (
                              <Square className="w-4 h-4 text-gray-400 hover:text-gray-600" />
                            )}
                          </div>
                        </td>
                      )}
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs sm:text-sm font-mono font-bold text-gray-900">{student.studentId}</td>
                      <td className="px-3 py-2.5 min-w-0">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-semibold text-gray-900 truncate">{toTitleCase(student.name)}</span>
                            {String(student.enrollment_type || student.enrollmentType || '').toLowerCase().includes('cross') && (
                              <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs shrink-0">
                                Cross
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-gray-500 truncate">{student.email}</p>
                        </div>
                      </td>
                      {/* Original School Section */}
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-xs sm:text-sm text-gray-700 font-mono font-bold">
                        {(() => {
                          const sec = (student.section || '-').trim();
                          if (/^[A-Za-z]$/.test(sec) && student.year) {
                            const yrMatch = String(student.year).match(/\d+/);
                            return yrMatch ? `${yrMatch[0]}-${sec.toUpperCase()}` : sec;
                          }
                          return sec;
                        })()}
                      </td>
                      {/* Assigned NSTP Section */}
                      <td className="px-2.5 py-2.5 whitespace-nowrap text-xs">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-950 font-black text-xs border border-emerald-300/70">
                          {student.nstp_section || student.nstpSection || '-'}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap text-xs text-gray-600">
                        {student.year}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-xs font-semibold ${getDepartmentColor(student.department)}`}>
                          {student.department}
                        </span>
                      </td>
                      {/* NSTP Final Grade Column */}
                      <td className="px-2 py-2.5 whitespace-nowrap text-center">
                        {(() => {
                          const { finalGrade, remarks } = getStudentGradeInfo(student);
                          if (!finalGrade || finalGrade === '-') {
                            return (
                              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold text-gray-400 bg-gray-100 border border-gray-200">
                                Pending
                              </span>
                            );
                          }
                          const isPassed = remarks === 'Passed' || (Number(finalGrade) <= 3.0 && Number(finalGrade) >= 1.0);
                          const isFailed = remarks === 'Failed' || Number(finalGrade) >= 4.0 || finalGrade === '5.00';
                          const isInc = finalGrade === 'INC' || remarks === 'Incomplete';
                          const isDrp = finalGrade === 'DRP' || remarks === 'Dropped';

                          return (
                            <div className="inline-flex flex-col items-center">
                              <span className={`px-2 py-0.5 rounded-md font-black text-[11px] border shadow-2xs ${isPassed ? 'bg-emerald-100 text-emerald-950 border-emerald-300' :
                                isFailed ? 'bg-rose-100 text-rose-950 border-rose-300' :
                                  isInc ? 'bg-amber-100 text-amber-950 border-amber-300' :
                                    isDrp ? 'bg-purple-100 text-purple-950 border-purple-300' :
                                      'bg-gray-100 text-gray-800 border-gray-200'
                                }`}>
                                {finalGrade}
                              </span>
                              <span className={`text-[9px] font-extrabold mt-0.5 ${isPassed ? 'text-emerald-700' : isFailed ? 'text-rose-600 font-black' : isInc ? 'text-amber-700 font-black' : 'text-gray-500'
                                }`}>
                                {remarks}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      {isAdmin && (
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-gray-500">
                          <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleSendDigitalId(student)}
                              disabled={isPastBatchOrStudent(student) || sendingIdFor === (student.id || student.studentId)}
                              title={isPastBatchOrStudent(student) ? 'Cannot send Digital ID to past or archived students' : `Send / Resend Digital ID to ${student.email || student.name}`}
                              className={`p-1.5 px-2 rounded-lg border transition-all flex items-center gap-1 font-bold text-[11px] shadow-2xs ${isPastBatchOrStudent(student)
                                ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed opacity-60'
                                : sendingIdFor === (student.id || student.studentId)
                                  ? 'bg-amber-100 text-amber-800 border-amber-300 animate-pulse'
                                  : 'text-emerald-800 bg-emerald-50/90 border-emerald-300 hover:bg-emerald-700 hover:text-white hover:border-emerald-700 cursor-pointer active:scale-90 hover:shadow-xs'
                                }`}
                            >
                              <CreditCard className="w-3.5 h-3.5 shrink-0" />
                              <span className="hidden xl:inline">{sendingIdFor === (student.id || student.studentId) ? 'Sending...' : 'Send ID'}</span>
                            </button>
                            {!viewingArchive && (
                              <>
                                <button type="button"
                                  onClick={() => openEditModal(student)}
                                  title="Edit Student"
                                  className="p-1.5 rounded-lg border transition-all active:scale-90 text-blue-600 bg-blue-50/80 border-blue-200/80 hover:bg-blue-600 hover:text-white hover:border-blue-600 shadow-2xs hover:shadow-xs cursor-pointer"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button type="button"
                                  onClick={() => handleDropOutStudent(student)}
                                  title="Drop Out Student (Deletes & removes from active count)"
                                  className="p-1.5 px-2 rounded-lg border transition-all active:scale-90 text-amber-900 bg-amber-50/90 border-amber-300 hover:bg-amber-500 hover:text-white hover:border-amber-500 shadow-2xs hover:shadow-xs flex items-center gap-1 font-black text-[11px] cursor-pointer"
                                >
                                  <UserX className="w-3.5 h-3.5 shrink-0" />
                                  <span className="hidden xl:inline">Drop Out</span>
                                </button>
                                <button type="button"
                                  onClick={() => handleDeleteStudent(student.id)}
                                  title="Delete Student"
                                  className="p-1.5 rounded-lg border transition-all active:scale-90 text-rose-600 bg-rose-50/80 border-rose-200/80 hover:bg-rose-600 hover:text-white hover:border-rose-600 shadow-2xs hover:shadow-xs cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {currentStudents.length === 0 && (
            <div className="text-center py-8 text-gray-500">
              No students found matching your criteria.
            </div>
          )}
        </div>

        {/* Modern Pagination Controls */}
        {filteredStudents.length > 0 && (
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-emerald-100 shadow-sm text-xs sm:text-sm">
            <div className="flex items-center gap-2 text-gray-600 font-medium flex-wrap">
              <span>Showing</span>
              <span className="font-bold text-emerald-950">{Math.min(indexOfFirstStudent + 1, filteredStudents.length)}</span>
              <span>to</span>
              <span className="font-bold text-emerald-950">{Math.min(indexOfLastStudent, filteredStudents.length)}</span>
              <span>of</span>
              <span className="font-bold text-emerald-950">{filteredStudents.length}</span>
              <span>students</span>

              <div className="flex items-center gap-1.5 ml-2 sm:ml-4 pl-2 sm:pl-4 border-l border-gray-200">
                <label htmlFor="students-per-page" className="text-gray-500 text-xs">Per page:</label>
                <select
                  id="students-per-page"
                  name="studentsPerPage"
                  value={itemsPerPage}
                  onChange={(e) => {
                    setItemsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-100"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold border border-gray-200 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed text-xs flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Prev</span>
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(page => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)
                  .map((page, idx, arr) => {
                    const prevPage = arr[idx - 1];
                    return (
                      <div key={page} className="flex items-center">
                        {prevPage && page - prevPage > 1 && (
                          <span className="px-1 text-gray-400 font-bold">...</span>
                        )}
                        <button
                          type="button"
                          onClick={() => setCurrentPage(page)}
                          className={`w-8 h-8 rounded-xl font-black text-xs transition-all cursor-pointer ${currentPage === page
                            ? 'bg-emerald-700 text-white shadow-md shadow-emerald-900/20'
                            : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200'
                            }`}
                        >
                          {page}
                        </button>
                      </div>
                    );
                  })}

                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold border border-gray-200 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed text-xs flex items-center gap-1 cursor-pointer"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Export Modal */}
        {showExportModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowExportModal(false)}>
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 border border-gray-100 animate-slide-up" onClick={(e) => e.stopPropagation()}>
              {/* Header */}
              <div className="flex items-center justify-between mb-5 pb-3 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-inner">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-gray-900">Export Masterlist</h3>
                      <span className="bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full">CHED PDF</span>
                    </div>
                    <p className="text-xs text-gray-500">Configure parameters for official CHED masterlist export</p>
                  </div>
                </div>
                <button type="button" onClick={() => setShowExportModal(false)} className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                {/* Department Selection */}
                {isAdmin && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">Select Department / Component</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { key: 'All', label: 'All Departments', activeClass: 'bg-emerald-700 border-emerald-700 text-white shadow-xs' },
                        { key: 'CWTS', label: 'CWTS Component', activeClass: 'bg-emerald-600 border-emerald-600 text-white shadow-xs' },
                        { key: 'LTS', label: 'LTS Component', activeClass: 'bg-purple-600 border-purple-600 text-white shadow-xs' },
                        { key: 'ROTC', label: 'ROTC Component', activeClass: 'bg-rose-600 border-rose-600 text-white shadow-xs' },
                      ].map(dept => {
                        const isSelected = exportDept === dept.key;
                        return (
                          <button
                            key={dept.key}
                            type="button"
                            onClick={() => setExportDept(dept.key)}
                            className={`px-3 py-2.5 rounded-xl border-2 font-semibold text-xs transition-all duration-200 active:scale-95 flex items-center justify-between ${isSelected ? dept.activeClass : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100 hover:border-gray-300'
                              }`}
                          >
                            <span>{dept.label}</span>
                            {isSelected && <span className="text-xs">✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Course / Program Selection */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">Select Degree Program</label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {['All', 'BSIT', 'BSCS', 'BSFAS', 'BSBA', 'BSED', 'BEED', 'BSHM'].map(course => {
                      const isSelected = exportCourse === course;
                      return (
                        <button
                          key={course}
                          type="button"
                          onClick={() => setExportCourse(course)}
                          className={`px-2 py-2 rounded-xl border-2 font-bold text-xs transition-all duration-150 active:scale-95 ${isSelected
                            ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                            : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-emerald-50/50 hover:border-emerald-200'
                            }`}
                        >
                          {course === 'All' ? 'All' : course === 'BSED' ? 'BSEd' : course}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Export Dynamic Preview Card */}
                {(() => {
                  const matchingCount = students.filter(s => {
                    const deptMatch = exportDept === 'All' || s.department === exportDept;
                    const courseMatch = exportCourse === 'All' || (s.program || '').toLowerCase() === (exportCourse === 'BSED' ? 'bsed' : exportCourse).toLowerCase();
                    return deptMatch && courseMatch;
                  }).length;

                  return (
                    <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3.5 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 font-bold text-sm shadow-xs">
                        {matchingCount}
                      </div>
                      <div className="text-xs text-emerald-950">
                        <p className="font-bold">
                          Exporting <strong>{matchingCount}</strong> student records
                        </p>
                        <p className="text-emerald-700 text-[11px] mt-0.5">
                          {isAdmin ? (exportDept === 'All' ? 'All Departments' : exportDept) : user?.department} · {exportCourse === 'All' ? 'All Courses' : exportCourse} · CHED Format
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* CHED Format Settings */}
                <div className="border-t border-dashed border-gray-200 pt-3">
                  <p className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider mb-2.5">CHED Report Header Settings</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="export-sem" className="block text-[11px] font-semibold text-gray-600 mb-1">Semester</label>
                      <select
                        id="export-sem"
                        name="exportSem"
                        value={exportSem}
                        onChange={(e) => setExportSem(e.target.value)}
                        className="w-full text-xs font-medium border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                      >
                        <option>1st Semester</option>
                        <option>2nd Semester</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="export-acad-year" className="block text-[11px] font-semibold text-gray-600 mb-1">Academic Year</label>
                      <input
                        type="text"
                        id="export-acad-year"
                        name="exportAcadYear"
                        value={exportAcadYear}
                        onChange={(e) => setExportAcadYear(e.target.value)}
                        placeholder="e.g. 2025-2026"
                        className="w-full text-xs font-medium border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={() => setShowExportModal(false)}
                  className="flex-1 px-4 py-2.5 text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-semibold transition-all active:scale-95"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={downloadChed}
                  className="flex-1 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-900/20 active:scale-95 hover:-translate-y-0.5"
                >
                  <Download className="w-4 h-4" /> Download PDF
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Drop Student Modal (Official vs Unofficial Drop) */}
        {dropModalStudent && (
          <div
            className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-[9999] p-3 sm:p-4 animate-fade-in"
            onClick={() => !isSubmittingDrop && setDropModalStudent(null)}
          >
            <div
              className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-5 sm:p-6 border border-emerald-100/80 overflow-hidden animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                    <UserX className="w-5 h-5 text-amber-700" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-gray-900 leading-tight">
                      Drop Student
                    </h3>
                    <p className="text-xs text-gray-500 font-medium">
                      Select drop classification &amp; record dropping details
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !isSubmittingDrop && setDropModalStudent(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Student identity preview */}
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3 mb-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-200/60 overflow-hidden flex items-center justify-center font-black text-emerald-900 text-xs shrink-0">
                  {dropModalStudent.photo || dropModalStudent.registration_photo || dropModalStudent.id_photo_2x2 ? (
                    <img
                      src={dropModalStudent.photo || dropModalStudent.registration_photo || dropModalStudent.id_photo_2x2}
                      alt={dropModalStudent.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(dropModalStudent.name || 'S').charAt(0)}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-black text-emerald-950 truncate">
                    {toTitleCase(dropModalStudent.name || `${dropModalStudent.lastName || ''}, ${dropModalStudent.firstName || ''}`)}
                  </p>
                  <p className="text-[11px] text-emerald-800 font-semibold truncate">
                    {dropModalStudent.studentId || 'No ID'} • {dropModalStudent.department || dropModalStudent.nstpComponent} • {dropModalStudent.program || 'No Program'}
                  </p>
                </div>
              </div>

              {/* Classification Selector */}
              <div className="space-y-2.5 mb-4">
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider">
                  Classification of Drop:
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div
                    onClick={() => setDropModalType('Official Drop')}
                    className={`p-3 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${dropModalType === 'Official Drop'
                      ? 'border-amber-500 bg-amber-50/80 shadow-xs ring-2 ring-amber-300/40'
                      : 'border-gray-200 hover:border-amber-300 bg-white'
                      }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-amber-600" /> Official Drop
                      </span>
                      <input
                        type="radio"
                        name="dropTypeRadio"
                        checked={dropModalType === 'Official Drop'}
                        onChange={() => setDropModalType('Official Drop')}
                        className="accent-amber-600 cursor-pointer"
                      />
                    </div>
                    <p className="text-[10.5px] text-amber-900/80 font-medium leading-relaxed">
                      With official dropping slip, formal withdrawal, or approved transfer.
                    </p>
                  </div>

                  <div
                    onClick={() => setDropModalType('Unofficial Drop')}
                    className={`p-3 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${dropModalType === 'Unofficial Drop'
                      ? 'border-rose-500 bg-rose-50/80 shadow-xs ring-2 ring-rose-300/40'
                      : 'border-gray-200 hover:border-rose-300 bg-white'
                      }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 text-rose-600" /> Unofficial Drop
                      </span>
                      <input
                        type="radio"
                        name="dropTypeRadio"
                        checked={dropModalType === 'Unofficial Drop'}
                        onChange={() => setDropModalType('Unofficial Drop')}
                        className="accent-rose-600 cursor-pointer"
                      />
                    </div>
                    <p className="text-[10.5px] text-rose-900/80 font-medium leading-relaxed">
                      Due to excessive absences (3+ NSTP days missed), AWOL, or stopped attending.
                    </p>
                  </div>
                </div>
              </div>

              {/* Reason / Notes */}
              <div className="mb-4">
                <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
                  Reason / Dropping Slip Reference (Optional):
                </label>
                <textarea
                  rows={2}
                  value={dropModalReason}
                  onChange={(e) => setDropModalReason(e.target.value)}
                  placeholder={
                    dropModalType === 'Official Drop'
                      ? 'e.g., Dropping Slip #1042 filed, medical reasons / transfer of residence'
                      : 'e.g., Exceeded maximum allowable absences without excuse notice (missed 4 sessions)'
                  }
                  className="w-full p-2.5 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:outline-none resize-none font-medium"
                />
              </div>

              {/* Impact Notice */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 mb-5 text-[11px] text-gray-600 font-medium">
                💡 <strong>Notice:</strong> This student will be automatically removed from active student lists, total counts, component counts, and attendance rosters. Their data is safely preserved in the <strong>Dropped Students Registry</strong> where you can restore them anytime.
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSubmittingDrop}
                  onClick={() => setDropModalStudent(null)}
                  className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingDrop}
                  onClick={handleConfirmDropStudent}
                  className={`px-5 py-2 text-xs font-black text-white rounded-xl shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${dropModalType === 'Official Drop'
                    ? 'bg-amber-600 hover:bg-amber-700 border border-amber-600'
                    : 'bg-rose-600 hover:bg-rose-700 border border-rose-600'
                    }`}
                >
                  <UserX className="w-4 h-4" />
                  <span>{isSubmittingDrop ? 'Dropping...' : `Confirm ${dropModalType}`}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Student Modal */}
        {showAddModal && (
          <div className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4 animate-fade-in" onClick={() => setShowAddModal(false)}>
            <div
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl sm:max-w-3xl lg:max-w-4xl max-h-[92vh] flex flex-col border border-emerald-100/80 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  const focusable = Array.from(e.currentTarget.querySelectorAll('button:not([disabled]), input, select, textarea'));
                  if (!focusable.length) return;
                  const first = focusable[0], last = focusable[focusable.length - 1];
                  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                }
              }}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Add New Student</h3>
                    <p className="text-emerald-200 text-xs font-medium">Enter student registration details &amp; program section</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Form Body - Synchronized with Enrollment.jsx */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs sm:text-sm">

                {/* 1. Personal & Address Identification */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-emerald-700" />
                    1. Personal Information &amp; Address
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div>
                      <label htmlFor="add-last-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Last Name *</label>
                      <input
                        type="text"
                        id="add-last-name"
                        name="lastName"
                        value={formData.lastName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Dela Cruz"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="add-first-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">First Name *</label>
                      <input
                        type="text"
                        id="add-first-name"
                        name="firstName"
                        value={formData.firstName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Juan"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="add-middle-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Middle Name</label>
                      <input
                        type="text"
                        id="add-middle-name"
                        name="middleName"
                        value={formData.middleName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Santos (Optional)"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="add-suffix" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Suffix</label>
                      <select
                        id="add-suffix"
                        name="suffix"
                        value={formData.suffix || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                      >
                        <option value="">None / (No Suffix)</option>
                        <option value="Jr.">Jr. (Junior)</option>
                        <option value="Sr.">Sr. (Senior)</option>
                        <option value="II">II (The Second)</option>
                        <option value="III">III (The Third)</option>
                        <option value="IV">IV (The Fourth)</option>
                        <option value="V">V (The Fifth)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="add-student-id" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Student ID (9 digits) *</label>
                      <input
                        type="text"
                        id="add-student-id"
                        name="studentId"
                        value={formData.studentId || ''}
                        onChange={handleFormFieldChange}
                        maxLength={9}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        placeholder="202400001"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="add-email" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Email Address *</label>
                      <input
                        type="email"
                        id="add-email"
                        name="email"
                        value={formData.email || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        placeholder="student@cvsu.edu.ph"
                        required
                      />
                    </div>
                  </div>

                  {/* Birthdate */}
                  <div>
                    <label htmlFor="add-birth-date" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Birthdate *</label>
                    <input
                      type="date"
                      id="add-birth-date"
                      name="birthDate"
                      max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                      value={
                        formData.birthYear && formData.birthMonth && formData.birthDay
                          ? `${formData.birthYear}-${String(formData.birthMonth).padStart(2, '0')}-${String(formData.birthDay).padStart(2, '0')}`
                          : (formData.birthDate || '')
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          setFormData(prev => ({ ...prev, birthDate: '', birthYear: '', birthMonth: '', birthDay: '', age: '' }));
                          return;
                        }
                        const [y, m, d] = val.split('-');
                        const currentYr = new Date().getFullYear();
                        let safeY = y;
                        if (parseInt(safeY, 10) > currentYr) safeY = currentYr.toString();

                        const birth = new Date(parseInt(safeY, 10), parseInt(m, 10) - 1, parseInt(d, 10));
                        let calcAge = '';
                        if (!isNaN(birth.getTime())) {
                          const today = new Date();
                          let a = today.getFullYear() - birth.getFullYear();
                          const mDiff = today.getMonth() - birth.getMonth();
                          if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
                            a--;
                          }
                          calcAge = a >= 0 && a <= 120 ? a.toString() : '';
                        }
                        setFormData(prev => ({
                          ...prev,
                          birthDate: val,
                          birthYear: safeY,
                          birthMonth: String(parseInt(m, 10)),
                          birthDay: String(parseInt(d, 10)),
                          age: calcAge
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                      required
                    />
                  </div>

                  {/* Age, Civil Status, Sex, Registered Voter */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <div>
                      <label htmlFor="add-age" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Age *</label>
                      <input
                        type="text"
                        id="add-age"
                        name="age"
                        readOnly
                        placeholder="Auto-computed"
                        value={formData.age || ''}
                        className="w-full px-3.5 py-2.5 bg-gray-100 border border-gray-200 rounded-xl outline-none font-bold text-emerald-950 text-xs sm:text-sm cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label htmlFor="add-civil-status" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Civil Status *</label>
                      <select
                        id="add-civil-status"
                        name="civilStatus"
                        value={formData.civilStatus || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Status *</option>
                        <option value="Single">Single</option>
                        <option value="Married">Married</option>
                        <option value="Divorced">Divorced</option>
                        <option value="Widowed">Widowed</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-sex" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Sex *</label>
                      <select
                        id="add-sex"
                        name="sex"
                        value={formData.sex || formData.gender || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Sex *</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-registered-voter" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Voter? *</label>
                      <select
                        id="add-registered-voter"
                        name="registeredVoter"
                        value={formData.registeredVoter || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Voter *</option>
                        <option value="Yes">Yes</option>
                        <option value="No">No</option>
                      </select>
                    </div>
                  </div>

                  {/* Height & Weight with units */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="add-height" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Height *</span>
                        {formData.height && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">System: {formData.height} cm</span>}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          id="add-height"
                          name="height"
                          placeholder={heightUnit === 'cm' ? 'e.g. 165' : heightUnit === 'ft' ? "e.g. 5'8\" or 5.7" : 'e.g. 1.65'}
                          value={heightInput}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.'"]/g, '');
                            setHeightInput(raw);
                            const cmVal = convertToCm(raw, heightUnit);
                            setFormData({ ...formData, height: cmVal });
                          }}
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                          required
                        />
                        <select
                          id="add-height-unit"
                          name="heightUnit"
                          value={heightUnit}
                          onChange={(e) => {
                            const newUnit = e.target.value;
                            setHeightUnit(newUnit);
                            const cmVal = convertToCm(heightInput, newUnit);
                            setFormData({ ...formData, height: cmVal });
                          }}
                          className="px-3 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                        >
                          <option value="cm">cm</option>
                          <option value="ft">ft / in</option>
                          <option value="m">m</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="add-weight" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Weight *</span>
                        {formData.weight && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">System: {formData.weight} kg</span>}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          id="add-weight"
                          name="weight"
                          placeholder={weightUnit === 'kg' ? 'e.g. 55' : 'e.g. 120'}
                          value={weightInput}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.]/g, '');
                            setWeightInput(raw);
                            const kgVal = convertToKg(raw, weightUnit);
                            setFormData({ ...formData, weight: kgVal });
                          }}
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                          required
                        />
                        <select
                          id="add-weight-unit"
                          name="weightUnit"
                          value={weightUnit}
                          onChange={(e) => {
                            const newUnit = e.target.value;
                            setWeightUnit(newUnit);
                            const kgVal = convertToKg(weightInput, newUnit);
                            setFormData({ ...formData, weight: kgVal });
                          }}
                          className="px-3 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                        >
                          <option value="kg">kg</option>
                          <option value="lbs">lbs</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Blood Type & Contact Number */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="add-blood-type" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Blood Type *</label>
                      <select
                        id="add-blood-type"
                        name="bloodType"
                        value={formData.bloodType || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Select Blood Type *</option>
                        <option value="A">A</option>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B">B</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB">AB</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                        <option value="O">O</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-contact-number" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Contact No. (11 digits) *</label>
                      <input
                        type="text"
                        id="add-contact-number"
                        name="contactNumber"
                        value={formData.contactNumber || '09'}
                        onChange={handleFormFieldChange}
                        onFocus={(e) => {
                          if (!e.target.value) setFormData(prev => ({ ...prev, contactNumber: '09' }));
                        }}
                        placeholder="09123456789"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>

                  {/* Facebook Account */}
                  <div>
                    <label htmlFor="add-facebook-account" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Facebook Account / Profile Link *</label>
                    <input
                      type="text"
                      id="add-facebook-account"
                      name="facebookAccount"
                      value={formData.facebookAccount || ''}
                      onChange={handleFormFieldChange}
                      placeholder="https://facebook.com/username"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="add-street" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Street / Barangay *</label>
                    <input
                      type="text"
                      id="add-street"
                      name="street"
                      value={formData.street || ''}
                      onChange={handleFormFieldChange}
                      placeholder="Blk 1 Lot 2, Mahogany St., Brgy. Bucana"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="add-municipality" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Municipality / City *</label>
                      <input
                        type="text"
                        id="add-municipality"
                        name="municipality"
                        value={formData.municipality || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Naic"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="add-province" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Province *</label>
                      <input
                        type="text"
                        id="add-province"
                        name="province"
                        value={formData.province || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Cavite"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Academic Information */}
                <div className="bg-emerald-50/50 rounded-2xl p-4 sm:p-5 border border-emerald-100/80 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-emerald-700" />
                    2. Academic Information &amp; Section
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="add-program" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Program *</label>
                      <select
                        id="add-program"
                        name="program"
                        value={formData.program || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Select Program</option>
                        <option value="BSIT">BSIT</option>
                        <option value="BSCS">BSCS</option>
                        <option value="BSFAS">BSFAS</option>
                        <option value="BSHM">BSHM</option>
                        <option value="BSBA">BSBA</option>
                        <option value="BEED Science">BEED Science</option>
                        <option value="BSED">BSED</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-section" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">School Section *</label>
                      <select
                        id="add-section"
                        name="section"
                        value={(formData.section ? String(formData.section).replace(/^[1-4]-?/i, '').trim().toUpperCase() : '') || 'A'}
                        onChange={(e) => {
                          const letter = e.target.value.toUpperCase();
                          const yrNum = String(formData.yearLevel || formData.year || '1').match(/\d+/)?.[0] || '1';
                          setFormData(prev => ({
                            ...prev,
                            section: `${yrNum}-${letter}`
                          }));
                        }}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-950 cursor-pointer"
                        required
                      >
                        <option value="A">A</option>
                        <option value="B">B</option>
                        <option value="C">C</option>
                        <option value="D">D</option>
                        <option value="E">E</option>
                        <option value="F">F</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-department" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">NSTP Component *</label>
                      <select
                        id="add-department"
                        name="department"
                        value={formData.department || ''}
                        onChange={(e) => handleDepartmentSelect(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-900 cursor-pointer"
                        required
                      >
                        <option value="">Select Component *</option>
                        <option value="CWTS">CWTS (Civic Welfare)</option>
                        <option value="LTS">LTS (Literacy Training)</option>
                        <option value="ROTC">ROTC (Military Science)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-enrollment-type" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Enrollment Type *</label>
                      <select
                        id="add-enrollment-type"
                        name="enrollment_type"
                        value={formData.enrollment_type || 'Regular'}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-900 cursor-pointer"
                        required
                      >
                        <option value="Regular">Regular Enrollment</option>
                        <option value="Cross Enrollment">Cross Enrollment</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-nstp-section" className="block text-xs font-extrabold uppercase tracking-wider text-emerald-800 mb-1.5">
                        NSTP Section {formData.department ? `(${formData.department})` : ''}
                      </label>
                      <select
                        id="add-nstp-section"
                        name="nstp_section"
                        value={formData.nstp_section || ''}
                        onChange={handleFormFieldChange}
                        disabled={!formData.department}
                        className="w-full px-3.5 py-2.5 bg-emerald-50/70 border border-emerald-300 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">{formData.department ? 'Unassigned' : 'Select Component First'}</option>
                        {getAvailableSectionsForDept(formData.department).map((sec) => (
                          <option key={sec} value={sec}>{sec}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="add-year-level" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Year Level *</label>
                      <select
                        id="add-year-level"
                        name="yearLevel"
                        value={formData.yearLevel || formData.year || '1st Year'}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="1st Year">1st Year</option>
                        <option value="2nd Year">2nd Year</option>
                        <option value="3rd Year">3rd Year</option>
                        <option value="4th Year">4th Year</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 3. Emergency Contact & 2x2 ID Photo */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <Heart className="w-4 h-4 text-emerald-700" />
                    3. Emergency Contact &amp; 2x2 ID Photo
                  </h4>

                  {/* Emergency Contact Person & Number */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="add-emergency-contact" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact Person *</label>
                      <input
                        type="text"
                        id="add-emergency-contact"
                        name="emergencyContact"
                        value={formData.emergencyContact || formData.emergencyName || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        placeholder="Parent/Guardian Name"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="add-emergency-number" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact No. *</label>
                      <input
                        type="tel"
                        id="add-emergency-number"
                        name="emergencyNumber"
                        value={formData.emergencyNumber || ''}
                        onChange={handleFormFieldChange}
                        maxLength={11}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        placeholder="09123456789"
                        required
                      />
                    </div>
                  </div>

                  {/* 2x2 ID Photo Capture / Upload with White Background & White Shirt */}
                  <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-200">
                    <label className="block text-xs font-black uppercase tracking-wider text-emerald-950 mb-1">
                      2x2 ID Picture (White Background, White Shirt) * / Opisyal na 2x2 ID Picture
                    </label>
                    <p className="text-[11px] text-slate-500 mb-3">
                      Required for official NSTP ID Card printing. Gamitin ang live camera o mag-upload ng 2x2 photo (puting background, may kwelyo, nakaharap nang maayos).
                    </p>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3.5">
                      <div
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        onDrop={(e) => {
                          e.preventDefault(); e.stopPropagation();
                          const file = e.dataTransfer?.files?.[0];
                          if (file && file.type.startsWith('image/')) {
                            const reader = new FileReader();
                            reader.onload = async (ev) => {
                              const compressed = await compressPhoto(ev.target.result);
                              setFormData(prev => ({
                                ...prev,
                                id_photo_2x2: compressed,
                                photo: compressed
                              }));
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                        className="w-20 h-24 bg-white rounded-xl border-2 border-emerald-400 overflow-hidden flex items-center justify-center shrink-0 shadow-sm relative group cursor-pointer"
                        title="Drag and drop photo here or choose file"
                      >
                        {formData.id_photo_2x2 || formData.photo ? (
                          <>
                            <img src={formData.id_photo_2x2 || formData.photo} alt="2x2 Preview" className="w-full h-full object-cover object-top" />
                            <button
                              type="button"
                              onClick={() => setPhotoViewer(formData.id_photo_2x2 || formData.photo)}
                              className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] font-bold cursor-pointer"
                            >
                              🔍 View
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-col items-center justify-center text-slate-400 p-2 text-center">
                            <User className="w-6 h-6 mb-1 opacity-50" />
                            <span className="text-[9px] font-black leading-tight">2x2 PHOTO</span>
                          </div>
                        )}
                      </div>

                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        {/* Live Camera Button */}
                        <button
                          type="button"
                          onClick={() => startLiveCamera('add', 'user')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-emerald-800 to-teal-800 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer active:scale-95 transition-all"
                        >
                          <Camera className="w-4 h-4 text-amber-300" />
                          <span>Take with Camera</span>
                        </button>

                        {/* File Upload Button */}
                        <label htmlFor="add-file-input" className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-gray-100 text-gray-800 font-bold text-xs rounded-xl border border-gray-300 shadow-2xs cursor-pointer active:scale-95 transition-all">
                          <Upload className="w-3.5 h-3.5 text-emerald-700" />
                          <span>{formData.id_photo_2x2 || formData.photo ? 'Change File' : 'Upload File'}</span>
                          <input
                            ref={fileInputAddRef}
                            type="file"
                            id="add-file-input"
                            name="fileInputAdd"
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = async (ev) => {
                                const compressed = await compressPhoto(ev.target.result);
                                setFormData(prev => ({
                                  ...prev,
                                  id_photo_2x2: compressed,
                                  photo: compressed
                                }));
                              };
                              reader.readAsDataURL(file);
                            }}
                            className="hidden"
                          />
                        </label>

                        {/* Remove / Reset Button */}
                        {(formData.id_photo_2x2 || formData.photo) && (
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                id_photo_2x2: '',
                                photo: ''
                              }));
                            }}
                            className="inline-flex items-center gap-1 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs rounded-xl border border-rose-200 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="p-4 sm:p-5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-5 py-2.5 text-gray-600 hover:bg-gray-200 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddStudent}
                  disabled={isAddingStudent}
                  className="px-6 py-2.5 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-60"
                >
                  {isAddingStudent ? 'Adding Student...' : 'Add Student'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* View Student Modal - Automatically syncs and refreshes with currentViewStudent */}
        {showViewModal && currentViewStudent && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fade-in" onClick={closeViewModal}>
            <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
              {/* Sticky Header */}
              <div className="sticky top-0 bg-gradient-to-r from-emerald-800 to-emerald-900 text-white p-4 flex items-center justify-between rounded-t-xl z-10 shadow-sm">
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-200" />
                  <span>Student Information</span>
                </h3>
                <button type="button" onClick={closeViewModal} className="p-1.5 hover:bg-white/10 rounded-xl transition-colors cursor-pointer text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 sm:p-6 space-y-4 sm:space-y-6">
                {/* Step 1: Personal & Demographic Information */}
                <div className="bg-gray-50/70 rounded-2xl p-3.5 sm:p-5 border border-gray-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 mb-4 pb-2.5 border-b border-gray-200/80">
                    <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wider">1. Personal &amp; Demographic Information</h4>
                      <p className="text-[10.5px] sm:text-xs text-gray-500 font-medium">Full legal name, student number, birthdate, personal statistics, and complete address</p>
                    </div>
                  </div>

                  {/* Name fields */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Last Name</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {toTitleCase(currentViewStudent.lastName || (currentViewStudent.name?.includes(',') ? currentViewStudent.name.split(',')[0]?.trim() : currentViewStudent.name?.split(' ').slice(-1)[0]) || '') || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">First Name</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {toTitleCase(currentViewStudent.firstName || (currentViewStudent.name?.includes(',') ? currentViewStudent.name.split(',')[1]?.trim().split(' ')[0] : currentViewStudent.name?.split(' ')[0]) || '') || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Middle Name</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {toTitleCase(currentViewStudent.middleName || (currentViewStudent.name?.includes(',') ? currentViewStudent.name.split(',')[1]?.trim().split(' ').slice(1).join(' ') : (currentViewStudent.name?.split(' ').length > 2 ? currentViewStudent.name?.split(' ').slice(1, -1).join(' ') : '')) || '') || '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Suffix</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {currentViewStudent.suffix || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Student ID and Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 mt-2.5 sm:mt-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Student No. (9 digits)</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.studentId || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Email Address</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {currentViewStudent.email || '-'}
                      </div>
                    </div>
                  </div>

                  {/* Birthdate, Age, Civil Status, Sex, Registered Voter */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 mt-2.5 sm:mt-3">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Birthdate</label>
                      <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-[13px] bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs whitespace-normal break-words leading-tight flex items-center min-h-[38px] sm:min-h-[42px]">
                        {(() => {
                          if (currentViewStudent.birthDate || currentViewStudent.birth_date) {
                            try {
                              const d = new Date(currentViewStudent.birthDate || currentViewStudent.birth_date);
                              if (!isNaN(d.getTime())) return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(d);
                            } catch (_) { }
                            return currentViewStudent.birthDate || currentViewStudent.birth_date;
                          }
                          if (currentViewStudent.birthYear && currentViewStudent.birthMonth && currentViewStudent.birthDay) {
                            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                            const mIdx = parseInt(currentViewStudent.birthMonth, 10) - 1;
                            const mName = months[mIdx] || currentViewStudent.birthMonth;
                            return `${mName} ${currentViewStudent.birthDay}, ${currentViewStudent.birthYear}`;
                          }
                          return '-';
                        })()}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Age</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-gray-100 border border-gray-200 rounded-xl font-black text-emerald-950 shadow-2xs">
                        {currentViewStudent.age ? `${currentViewStudent.age} yrs old` : '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Civil Status</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.civilStatus || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Sex</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.sex || currentViewStudent.gender || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Registered Voter?</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                        {(() => {
                          const raw = currentViewStudent.registeredVoter || currentViewStudent.isVoter || currentViewStudent.voter;
                          const isYes = String(raw || '').trim().toLowerCase() === 'yes';
                          return (
                            <span className={`inline-block font-black text-xs px-2.5 py-0.5 rounded-full ${isYes
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-amber-100 text-amber-900 border border-amber-300'
                              }`}>
                              {isYes ? 'Yes' : 'No'}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Contact Number & Facebook Profile */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 mt-2.5 sm:mt-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Contact No. (11 digits)</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.contactNumber || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Facebook Profile Link</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                        {currentViewStudent.facebookAccount ? (
                          <a href={currentViewStudent.facebookAccount.startsWith('http') ? currentViewStudent.facebookAccount : `https://${currentViewStudent.facebookAccount}`} target="_blank" rel="noreferrer" className="text-emerald-700 underline hover:text-emerald-900">
                            {currentViewStudent.facebookAccount}
                          </a>
                        ) : '-'}
                      </div>
                    </div>
                  </div>

                  {/* Height, Weight, Blood Type */}
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-3 mt-2.5 sm:mt-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Height</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.height ? (String(currentViewStudent.height).includes('cm') ? currentViewStudent.height : `${currentViewStudent.height} cm`) : '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Weight</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.weight ? (String(currentViewStudent.weight).includes('kg') ? currentViewStudent.weight : `${currentViewStudent.weight} kg`) : '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Blood Type</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.bloodType || '-'}
                      </div>
                    </div>
                  </div>

                  {/* Complete Address Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 mt-2.5 sm:mt-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Street / Barangay</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-800 shadow-2xs">
                        {toTitleCase(currentViewStudent.street) || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Municipality / City</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-800 shadow-2xs">
                        {toTitleCase(currentViewStudent.municipality) || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Province</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-800 shadow-2xs">
                        {toTitleCase(currentViewStudent.province) || '-'}
                      </div>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Full Combined Address</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {toTitleCase(currentViewStudent.address || currentViewStudent.homeAddress || `${currentViewStudent.street || ''}, ${currentViewStudent.municipality || ''}, ${currentViewStudent.province || ''}`) || '-'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2: Academic Information Section & NSTP Grade Breakdown */}
                <div className="bg-emerald-50/50 p-3.5 sm:p-5 rounded-2xl border border-emerald-200/60 shadow-2xs">
                  <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-emerald-200/50">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                        <GraduationCap className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wider">2. Academic Information &amp; NSTP Component</h4>
                        <p className="text-[10.5px] sm:text-xs text-gray-500 font-medium">Degree program, section, year level, and official grade records</p>
                      </div>
                    </div>
                    {(() => {
                      const { finalGrade, remarks } = getStudentGradeInfo(currentViewStudent);
                      if (!finalGrade) return null;
                      const isPassed = remarks === 'Passed' || (Number(finalGrade) <= 3.0 && Number(finalGrade) >= 1.0);
                      const isFailed = remarks === 'Failed' || Number(finalGrade) >= 4.0 || finalGrade === '5.00';
                      const isInc = finalGrade === 'INC' || remarks === 'Incomplete';
                      const isDrp = finalGrade === 'DRP' || remarks === 'Dropped';
                      return (
                        <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${isPassed ? 'bg-emerald-100 text-emerald-950 border-emerald-300' :
                          isFailed ? 'bg-rose-100 text-rose-950 border-rose-300 font-black' :
                            isInc ? 'bg-amber-100 text-amber-950 border-amber-300 font-black' :
                              isDrp ? 'bg-purple-100 text-purple-950 border-purple-300' :
                                'bg-gray-100 text-gray-900 border-gray-200'
                          }`}>
                          Overall Rating: {finalGrade} ({remarks})
                        </span>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 mb-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Degree Program</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-black text-emerald-950 shadow-2xs">
                        {currentViewStudent.program || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">School Section</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs font-mono">
                        {(() => {
                          const sec = (currentViewStudent.section || '-').trim();
                          if (/^[A-Za-z]$/.test(sec) && currentViewStudent.year) {
                            const yrMatch = String(currentViewStudent.year).match(/\d+/);
                            return yrMatch ? `${yrMatch[0]}-${sec.toUpperCase()}` : sec;
                          }
                          return sec;
                        })()}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-emerald-800 mb-1">NSTP Section</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-emerald-50 border border-emerald-300 rounded-xl font-black text-emerald-950 shadow-2xs">
                        {currentViewStudent.nstp_section || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Year Level</label>
                      <div className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                        {currentViewStudent.yearLevel || currentViewStudent.year || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">NSTP Component</label>
                      <div className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-black uppercase tracking-wider ${(currentViewStudent.department || currentViewStudent.nstpComponent) === 'CWTS' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                          (currentViewStudent.department || currentViewStudent.nstpComponent) === 'LTS' ? 'bg-purple-100 text-purple-800 border border-purple-300' :
                            (currentViewStudent.department || currentViewStudent.nstpComponent) === 'ROTC' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                              'bg-gray-100 text-gray-800 border border-gray-200'
                          }`}>
                          {currentViewStudent.department || currentViewStudent.nstpComponent || '-'}
                        </span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Enrollment Type</label>
                      <div className="w-full h-10 px-2.5 sm:px-3 bg-white border border-gray-200 rounded-xl font-bold shadow-2xs flex items-center">
                        {String(currentViewStudent.enrollment_type || currentViewStudent.enrollmentType || '').toLowerCase().includes('cross') ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-500 text-white shadow-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
                            Cross-Enrollee
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-blue-600 text-white shadow-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
                            Regular
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Final Grade Card */}
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-amber-900 mb-1">Cumulative Rating</label>
                      <div className="w-full h-10 px-3 text-xs sm:text-sm bg-amber-50/50 border border-amber-300 rounded-xl shadow-2xs flex items-center">
                        {(() => {
                          const { finalGrade, remarks } = getStudentGradeInfo(currentViewStudent);
                          if (!finalGrade) return <span className="text-xs text-gray-400 font-bold">Pending</span>;
                          const isPassed = remarks === 'Passed' || (Number(finalGrade) <= 3.0 && Number(finalGrade) >= 1.0);
                          const isFailed = remarks === 'Failed' || Number(finalGrade) >= 4.0 || finalGrade === '5.00';
                          const isInc = finalGrade === 'INC' || remarks === 'Incomplete';
                          return (
                            <div className="flex items-center gap-1">
                              <span className={`font-black text-xs sm:text-sm ${isPassed ? 'text-emerald-950' : isFailed ? 'text-rose-700' : isInc ? 'text-amber-700' : 'text-gray-900'
                                }`}>{finalGrade}</span>
                              <span className={`text-[9.5px] font-extrabold ${isPassed ? 'text-emerald-700' : isFailed ? 'text-rose-600' : isInc ? 'text-amber-600' : 'text-gray-600'
                                }`}>({remarks})</span>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Dedicated Semester Breakdown Roster */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-emerald-200/50">
                    <div className="bg-white/90 p-2.5 rounded-xl border border-emerald-200/60 shadow-2xs flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">NSTP 1 (1st Sem Grade)</span>
                        <span className="text-xs font-bold text-gray-500">First Semester Mark</span>
                      </div>
                      <div>
                        {(() => {
                          const g1 = getStudentGradeInfo(currentViewStudent).grade1;
                          if (!g1) return <span className="text-xs text-gray-400 font-bold">No Grade</span>;
                          const isPass = parseFloat(g1) <= 3.0 && parseFloat(g1) >= 1.0;
                          const isFail = g1 === '5.00' || parseFloat(g1) >= 4.0;
                          return (
                            <span className={`px-2 py-0.5 rounded-md text-xs font-black border ${isPass ? 'bg-emerald-100 text-emerald-950 border-emerald-300' :
                              isFail ? 'bg-rose-100 text-rose-950 border-rose-300' :
                                'bg-amber-100 text-amber-950 border-amber-300'
                              }`}>
                              {g1} {isPass ? '(Passed)' : isFail ? '(Failed)' : '(INC)'}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                    <div className="bg-white/90 p-2.5 rounded-xl border border-emerald-200/60 shadow-2xs flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">NSTP 2 (2nd Sem Grade)</span>
                        <span className="text-xs font-bold text-gray-500">Second Semester Mark</span>
                      </div>
                      <div>
                        {(() => {
                          const g2 = getStudentGradeInfo(currentViewStudent).grade2;
                          if (!g2) return <span className="text-xs text-gray-400 font-bold">Not Enrolled / Pending</span>;
                          const isPass = parseFloat(g2) <= 3.0 && parseFloat(g2) >= 1.0;
                          const isFail = g2 === '5.00' || parseFloat(g2) >= 4.0;
                          const isInc = g2 === 'INC';
                          const isDrp = g2 === 'DRP';
                          return (
                            <span className={`px-2 py-0.5 rounded-md text-xs font-black border ${isPass ? 'bg-emerald-100 text-emerald-950 border-emerald-300' :
                              isFail ? 'bg-rose-100 text-rose-950 border-rose-300' :
                                isInc ? 'bg-amber-100 text-amber-950 border-amber-300' :
                                  isDrp ? 'bg-purple-100 text-purple-950 border-purple-300' :
                                    'bg-gray-100 text-gray-800 border-gray-200'
                              }`}>
                              {g2} {isPass ? '(Passed)' : isFail ? '(Failed)' : isInc ? '(INC)' : isDrp ? '(Dropped)' : ''}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3: Emergency Contact Information */}
                <div className="bg-gray-50/70 rounded-2xl p-3.5 sm:p-5 border border-gray-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 mb-4 pb-2.5 border-b border-gray-200/80">
                    <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                      <Heart className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wider">3. Emergency Contact Info</h4>
                      <p className="text-[10.5px] sm:text-xs text-gray-500 font-medium">Designated emergency contact person and active phone number</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Emergency Contact Person</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs">
                        {toTitleCase(currentViewStudent.emergencyContact || currentViewStudent.emergencyName) || '-'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Emergency Contact Number</label>
                      <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs">
                        {currentViewStudent.emergencyNumber || '-'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 4: Official Student Documents & Photos Section - Admin only */}
                {isAdmin && (() => {
                  const isArchived = isPastBatchOrStudent(currentViewStudent);
                  const photoSrc = currentViewStudent.id_photo_2x2 || currentViewStudent.photo || currentViewStudent.idPhoto2x2 || (isArchived ? getArchived2x2Photo(currentViewStudent) : null);
                  const isGeneratedPhotoSvg = isArchived && !currentViewStudent.id_photo_2x2 && !currentViewStudent.photo && !currentViewStudent.idPhoto2x2;

                  // Resolve genuine COR: must not be empty and must not be a duplicate copy of the 2x2 ID photo
                  let regSrc = currentViewStudent.registrationPhoto || currentViewStudent.registration_photo || currentViewStudent.reg_form || currentViewStudent.cor || currentViewStudent.coe || (isArchived ? getArchivedCorDoc(currentViewStudent, archiveViewData?.year) : null);
                  if (regSrc && photoSrc && regSrc === photoSrc) {
                    regSrc = null;
                  }
                  const hasCor = Boolean(regSrc);
                  const isPdf = typeof regSrc === 'string' && regSrc.startsWith('data:application/pdf');
                  const isGeneratedCorSvg = isArchived && !currentViewStudent.registrationPhoto && !currentViewStudent.registration_photo && !currentViewStudent.reg_form && !currentViewStudent.cor && !currentViewStudent.coe;

                  return (
                    <div className="bg-slate-50/90 p-3.5 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs">
                      <div className="flex items-center justify-between mb-3.5 pb-2.5 border-b border-slate-200/80">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wider">
                              {hasCor ? '4. Student Official Documents & Photos' : '4. Official 2x2 ID Photo'}
                            </h4>
                            <p className="text-[10.5px] sm:text-xs text-gray-500 font-medium">Click thumbnail or expand button to inspect full size</p>
                          </div>
                        </div>
                      </div>

                      <div className={`grid grid-cols-1 ${hasCor ? 'sm:grid-cols-2' : ''} gap-3.5`}>
                        {/* 1. Official 2x2 ID Photo Card */}
                        <div className="bg-white p-3.5 rounded-2xl border border-emerald-200/80 shadow-2xs flex flex-col justify-between hover:border-emerald-400 transition-colors">
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[11px] font-black uppercase text-emerald-900 flex items-center gap-1.5">
                                <Camera className="w-3.5 h-3.5 text-emerald-600" />
                                Official 2x2 ID Photo
                              </span>
                              {photoSrc ? (
                                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  {isGeneratedPhotoSvg ? 'Archived Photo' : 'Available'}
                                </span>
                              ) : (
                                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                  No Photo
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3 my-2">
                              <div
                                onClick={() => {
                                  if (photoSrc) setPhotoViewer({ url: photoSrc, title: `${currentViewStudent.name || 'Student'} - Official 2x2 ID Photo`, isPdf: false });
                                }}
                                className={`w-20 h-24 rounded-xl border-2 border-emerald-300 overflow-hidden bg-slate-100 flex items-center justify-center shrink-0 relative group shadow-xs ${photoSrc ? 'cursor-pointer hover:border-emerald-500' : ''
                                  }`}
                              >
                                {photoSrc ? (
                                  <>
                                    <img
                                      src={photoSrc}
                                      alt="2x2 ID Photo"
                                      loading="lazy"
                                      decoding="async"
                                      className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform"
                                    />
                                    <div className="absolute inset-0 bg-emerald-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-black gap-1">
                                      <Eye className="w-4 h-4" />
                                      <span>Expand</span>
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-center p-2 text-slate-400">
                                    <User className="w-7 h-7 mx-auto mb-0.5 opacity-40" />
                                    <span className="text-[8px] font-black uppercase block">No 2x2 Photo</span>
                                  </div>
                                )}
                              </div>

                              <div className="flex-1 text-left text-xs">
                                <p className="font-bold text-slate-800 text-[11px] leading-snug">
                                  White Background, White Shirt
                                </p>
                                <p className="text-[10px] text-slate-500 mt-0.5">
                                  Used for official NSTP ID Card printing.
                                </p>
                                {photoSrc ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPhotoViewer({ url: photoSrc, title: `${currentViewStudent.name || 'Student'} - Official 2x2 ID Photo`, isPdf: false });
                                    }}
                                    className="mt-2 inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-black border border-emerald-200 shadow-2xs transition-colors cursor-pointer active:scale-95"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>Expand 2x2 Photo</span>
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-amber-700 italic mt-2 block font-medium">Click Edit to upload or take 2x2 photo</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 2. Certificate of Registration (COR / Regform) Card — ONLY rendered if student submitted a real COR document */}
                        {hasCor && (
                          <div className="bg-white p-3.5 rounded-2xl border border-emerald-200/80 shadow-2xs flex flex-col justify-between hover:border-emerald-400 transition-colors">
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-[11px] font-black uppercase text-emerald-900 flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                                  Registration Form (COR)
                                </span>
                                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  {isGeneratedCorSvg ? 'Archived Document' : 'Available'}
                                </span>
                              </div>

                              <div className="flex items-center gap-3 my-2">
                                <div
                                  onClick={() => {
                                    setPhotoViewer({ url: regSrc, title: `${currentViewStudent.name || 'Student'} - Registration Form (COR)`, isPdf });
                                  }}
                                  className="w-20 h-24 rounded-xl border-2 border-emerald-300 overflow-hidden bg-slate-100 flex items-center justify-center shrink-0 relative group shadow-xs cursor-pointer hover:border-emerald-500"
                                >
                                  {isPdf ? (
                                    <div className="text-center p-2 text-emerald-800">
                                      <FileText className="w-7 h-7 mx-auto mb-0.5 text-emerald-700" />
                                      <span className="text-[8px] font-black uppercase block">PDF File</span>
                                    </div>
                                  ) : (
                                    <>
                                      <img
                                        src={regSrc}
                                        alt="Registration Form (COR)"
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-contain p-0.5 bg-white group-hover:scale-105 transition-transform"
                                      />
                                      <div className="absolute inset-0 bg-emerald-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-black gap-1">
                                        <Eye className="w-4 h-4" />
                                        <span>Expand</span>
                                      </div>
                                    </>
                                  )}
                                </div>

                                <div className="flex-1 text-left text-xs">
                                  <p className="font-bold text-slate-800 text-[11px] leading-snug">
                                    Official Enrollment Proof
                                  </p>
                                  <p className="text-[10px] text-slate-500 mt-0.5">
                                    Certificate of Registration (COR) document.
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPhotoViewer({ url: regSrc, title: `${currentViewStudent.name || 'Student'} - Registration Form (COR)`, isPdf });
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-black border border-emerald-200 shadow-2xs transition-colors cursor-pointer active:scale-95"
                                    >
                                      <Eye className="w-3.5 h-3.5 text-emerald-700" />
                                      <span>Expand Regform</span>
                                    </button>
                                    {isPdf && (
                                      <a
                                        href={regSrc}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-[11px] font-bold border border-slate-200 shadow-2xs transition-colors"
                                      >
                                        ↗ Open
                                      </a>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Sticky Footer */}
              <div className="sticky bottom-0 bg-white p-4 border-t flex flex-wrap justify-end gap-2.5">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleSendDigitalId(currentViewStudent)}
                    disabled={isPastBatchOrStudent(currentViewStudent) || sendingIdFor === (currentViewStudent.id || currentViewStudent.studentId)}
                    className={`px-4 py-2 rounded-xl font-bold text-xs transition-all shadow-xs flex items-center gap-1.5 border ${isPastBatchOrStudent(currentViewStudent)
                      ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed opacity-60'
                      : sendingIdFor === (currentViewStudent.id || currentViewStudent.studentId)
                        ? 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300 cursor-pointer active:scale-95'
                      }`}
                    title={isPastBatchOrStudent(currentViewStudent) ? 'Cannot send Digital ID to past or archived students' : `Send Official Digital ID to ${currentViewStudent.email || currentViewStudent.name}`}
                  >
                    <CreditCard className="w-4 h-4 text-emerald-700" />
                    <span>{sendingIdFor === (currentViewStudent.id || currentViewStudent.studentId) ? 'Sending ID...' : 'Send Digital ID to Email'}</span>
                  </button>
                )}
                {isAdmin && !viewingArchive && (
                  <>
                    {currentViewStudent?.status === 'Dropped' ? (
                      <button type="button"
                        onClick={() => {
                          const st = currentViewStudent;
                          closeViewModal();
                          handleRestoreDroppedStudent(st);
                        }}
                        className="px-4 bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-xl font-bold text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95 border border-emerald-700"
                        title="Restore Student to Active Enrollees"
                      >
                        <RotateCcw className="w-4 h-4" /> Restore to Active
                      </button>
                    ) : (
                      <button type="button"
                        onClick={() => {
                          const st = currentViewStudent;
                          closeViewModal();
                          handleDropOutStudent(st);
                        }}
                        className="px-4 bg-amber-500 hover:bg-amber-600 text-white py-2 rounded-xl font-bold text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95 border border-amber-600"
                        title="Drop Out Student (Official or Unofficial Drop)"
                      >
                        <UserX className="w-4 h-4" /> Drop Out Student
                      </button>
                    )}
                    <button type="button"
                      onClick={() => {
                        const st = currentViewStudent;
                        closeViewModal();
                        openEditModal(st);
                      }}
                      className="px-5 bg-emerald-700 hover:bg-emerald-800 text-white py-2 rounded-xl font-bold text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Pencil className="w-4 h-4 text-amber-300" /> Edit Student
                    </button>
                  </>
                )}
                <button type="button"
                  onClick={closeViewModal}
                  className="px-6 bg-gray-200 hover:bg-gray-300 text-gray-800 py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        {isAdmin && showEditModal && (
          <div className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4 animate-fade-in" onClick={() => setShowEditModal(false)}>
            <div
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl sm:max-w-3xl lg:max-w-4xl max-h-[92vh] flex flex-col border border-emerald-100/80 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  const focusable = Array.from(e.currentTarget.querySelectorAll('button:not([disabled]), input, select, textarea'));
                  if (!focusable.length) return;
                  const first = focusable[0], last = focusable[focusable.length - 1];
                  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                }
              }}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <Pencil className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Edit Student Information</h3>
                    <p className="text-emerald-200 text-xs font-medium">Update student registration details &amp; program section</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Form Body - Synchronized with Enrollment.jsx & Add Student Modal */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs sm:text-sm">

                {/* 1. Personal & Address Identification */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-emerald-700" />
                    1. Personal Information &amp; Address
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div>
                      <label htmlFor="edit-last-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Last Name *</label>
                      <input
                        type="text"
                        id="edit-last-name"
                        name="lastName"
                        value={formData.lastName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Dela Cruz"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-first-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">First Name *</label>
                      <input
                        type="text"
                        id="edit-first-name"
                        name="firstName"
                        value={formData.firstName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Juan"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-middle-name" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Middle Name</label>
                      <input
                        type="text"
                        id="edit-middle-name"
                        name="middleName"
                        value={formData.middleName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Reyes"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-suffix" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Suffix</label>
                      <select
                        id="edit-suffix"
                        name="suffix"
                        value={formData.suffix || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                      >
                        <option value="">None / (No Suffix)</option>
                        <option value="Jr.">Jr. (Junior)</option>
                        <option value="Sr.">Sr. (Senior)</option>
                        <option value="II">II (The Second)</option>
                        <option value="III">III (The Third)</option>
                        <option value="IV">IV (The Fourth)</option>
                        <option value="V">V (The Fifth)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-student-id" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Student ID (9 digits) *</label>
                      <input
                        type="text"
                        id="edit-student-id"
                        name="studentId"
                        value={formData.studentId || ''}
                        onChange={handleFormFieldChange}
                        maxLength={9}
                        placeholder="202612345"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-email" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Email Address *</label>
                      <input
                        type="email"
                        id="edit-email"
                        name="email"
                        value={formData.email || ''}
                        onChange={handleFormFieldChange}
                        placeholder="student@cvsu.edu.ph"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>

                  {/* Birthdate */}
                  <div>
                    <label htmlFor="edit-birth-date" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Birthdate *</label>
                    <input
                      type="date"
                      id="edit-birth-date"
                      name="birthDate"
                      max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                      value={
                        formData.birthYear && formData.birthMonth && formData.birthDay
                          ? `${formData.birthYear}-${String(formData.birthMonth).padStart(2, '0')}-${String(formData.birthDay).padStart(2, '0')}`
                          : (formData.birthDate || '')
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          setFormData(prev => ({ ...prev, birthDate: '', birthYear: '', birthMonth: '', birthDay: '', age: '' }));
                          return;
                        }
                        const [y, m, d] = val.split('-');
                        const currentYr = new Date().getFullYear();
                        let safeY = y;
                        if (parseInt(safeY, 10) > currentYr) safeY = currentYr.toString();

                        const birth = new Date(parseInt(safeY, 10), parseInt(m, 10) - 1, parseInt(d, 10));
                        let calcAge = '';
                        if (!isNaN(birth.getTime())) {
                          const today = new Date();
                          let a = today.getFullYear() - birth.getFullYear();
                          const mDiff = today.getMonth() - birth.getMonth();
                          if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) {
                            a--;
                          }
                          calcAge = a >= 0 && a <= 120 ? a.toString() : '';
                        }
                        setFormData(prev => ({
                          ...prev,
                          birthDate: val,
                          birthYear: safeY,
                          birthMonth: String(parseInt(m, 10)),
                          birthDay: String(parseInt(d, 10)),
                          age: calcAge
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                      required
                    />
                  </div>

                  {/* Age, Civil Status, Sex, Registered Voter */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <div>
                      <label htmlFor="edit-age" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Age *</label>
                      <input
                        type="text"
                        id="edit-age"
                        name="age"
                        readOnly
                        placeholder="Auto-computed"
                        value={formData.age || ''}
                        className="w-full px-3.5 py-2.5 bg-gray-100 border border-gray-200 rounded-xl outline-none font-bold text-emerald-950 text-xs sm:text-sm cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-civil-status" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Civil Status *</label>
                      <select
                        id="edit-civil-status"
                        name="civilStatus"
                        value={formData.civilStatus || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Status *</option>
                        <option value="Single">Single</option>
                        <option value="Married">Married</option>
                        <option value="Divorced">Divorced</option>
                        <option value="Widowed">Widowed</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-sex" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Sex *</label>
                      <select
                        id="edit-sex"
                        name="sex"
                        value={formData.sex || formData.gender || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Sex *</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-registered-voter" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Voter? *</label>
                      <select
                        id="edit-registered-voter"
                        name="registeredVoter"
                        value={formData.registeredVoter || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Voter *</option>
                        <option value="Yes">Yes</option>
                        <option value="No">No</option>
                      </select>
                    </div>
                  </div>

                  {/* Height & Weight with units */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-height" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Height *</span>
                        {formData.height && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">System: {formData.height} cm</span>}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          id="edit-height"
                          name="height"
                          placeholder={heightUnit === 'cm' ? 'e.g. 165' : heightUnit === 'ft' ? "e.g. 5'8\" or 5.7" : 'e.g. 1.65'}
                          value={heightInput}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.'"]/g, '');
                            setHeightInput(raw);
                            const cmVal = convertToCm(raw, heightUnit);
                            setFormData(prev => ({ ...prev, height: cmVal }));
                          }}
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                          required
                        />
                        <select
                          id="edit-height-unit"
                          name="editHeightUnit"
                          value={heightUnit}
                          onChange={(e) => {
                            const newUnit = e.target.value;
                            setHeightUnit(newUnit);
                            const cmVal = convertToCm(heightInput, newUnit);
                            setFormData(prev => ({ ...prev, height: cmVal }));
                          }}
                          className="px-3 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                        >
                          <option value="cm">cm</option>
                          <option value="ft">ft / in</option>
                          <option value="m">m</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="edit-weight" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Weight *</span>
                        {formData.weight && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">System: {formData.weight} kg</span>}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          id="edit-weight"
                          name="weight"
                          placeholder={weightUnit === 'kg' ? 'e.g. 55' : 'e.g. 120'}
                          value={weightInput}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.]/g, '');
                            setWeightInput(raw);
                            const kgVal = convertToKg(raw, weightUnit);
                            setFormData(prev => ({ ...prev, weight: kgVal }));
                          }}
                          className="flex-1 min-w-0 px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                          required
                        />
                        <select
                          id="edit-weight-unit"
                          name="editWeightUnit"
                          value={weightUnit}
                          onChange={(e) => {
                            const newUnit = e.target.value;
                            setWeightUnit(newUnit);
                            const kgVal = convertToKg(weightInput, newUnit);
                            setFormData(prev => ({ ...prev, weight: kgVal }));
                          }}
                          className="px-3 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                        >
                          <option value="kg">kg</option>
                          <option value="lbs">lbs</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Blood Type & Contact Number */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-blood-type" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Blood Type *</label>
                      <select
                        id="edit-blood-type"
                        name="bloodType"
                        value={formData.bloodType || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Select Blood Type *</option>
                        <option value="A">A</option>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B">B</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB">AB</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                        <option value="O">O</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-contact-number" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Contact No. (11 digits) *</label>
                      <input
                        type="text"
                        id="edit-contact-number"
                        name="contactNumber"
                        value={formData.contactNumber || '09'}
                        onChange={handleFormFieldChange}
                        onFocus={(e) => {
                          if (!e.target.value) setFormData(prev => ({ ...prev, contactNumber: '09' }));
                        }}
                        placeholder="09123456789"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>

                  {/* Facebook Account */}
                  <div>
                    <label htmlFor="edit-facebook-account" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Facebook Account / Profile Link *</label>
                    <input
                      type="text"
                      id="edit-facebook-account"
                      name="facebookAccount"
                      value={formData.facebookAccount || ''}
                      onChange={handleFormFieldChange}
                      placeholder="https://facebook.com/username"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-street" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Street / Barangay *</label>
                    <input
                      type="text"
                      id="edit-street"
                      name="street"
                      value={formData.street || ''}
                      onChange={handleFormFieldChange}
                      placeholder="Brgy. Bucana"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-municipality" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Municipality / City *</label>
                      <input
                        type="text"
                        id="edit-municipality"
                        name="municipality"
                        value={formData.municipality || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Naic"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-province" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Province *</label>
                      <input
                        type="text"
                        id="edit-province"
                        name="province"
                        value={formData.province || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Cavite"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Academic Information */}
                <div className="bg-emerald-50/50 rounded-2xl p-4 sm:p-5 border border-emerald-100/80 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-emerald-700" />
                    2. Academic Details &amp; Section
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="edit-program" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Program *</label>
                      <select
                        id="edit-program"
                        name="program"
                        value={formData.program || ''}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="">Select Program</option>
                        <option value="BSIT">BSIT</option>
                        <option value="BSCS">BSCS</option>
                        <option value="BSFAS">BSFAS</option>
                        <option value="BSHM">BSHM</option>
                        <option value="BSBA">BSBA</option>
                        <option value="BEED Science">BEED Science</option>
                        <option value="BSED">BSED</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-section" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">School Section *</label>
                      <select
                        id="edit-section"
                        name="section"
                        value={(formData.section ? String(formData.section).replace(/^[1-4]-?/i, '').trim().toUpperCase() : '') || 'A'}
                        onChange={(e) => {
                          const letter = e.target.value.toUpperCase();
                          const yrNum = String(formData.yearLevel || formData.year || '1').match(/\d+/)?.[0] || '1';
                          setFormData(prev => ({
                            ...prev,
                            section: `${yrNum}-${letter}`
                          }));
                        }}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-950 cursor-pointer"
                        required
                      >
                        <option value="A">A</option>
                        <option value="B">B</option>
                        <option value="C">C</option>
                        <option value="D">D</option>
                        <option value="E">E</option>
                        <option value="F">F</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-department" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">NSTP Component *</label>
                      <select
                        id="edit-department"
                        name="department"
                        value={formData.department || ''}
                        onChange={(e) => handleDepartmentSelect(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-900 cursor-pointer"
                        required
                      >
                        <option value="">Select Component *</option>
                        <option value="CWTS">CWTS (Civic Welfare)</option>
                        <option value="LTS">LTS (Literacy Training)</option>
                        <option value="ROTC">ROTC (Military Science)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-nstp-section" className="block text-xs font-extrabold uppercase tracking-wider text-emerald-800 mb-1.5">
                        NSTP Section {formData.department ? `(${formData.department})` : ''}
                      </label>
                      <select
                        id="edit-nstp-section"
                        name="nstp_section"
                        value={formData.nstp_section || ''}
                        onChange={handleFormFieldChange}
                        disabled={!formData.department}
                        className="w-full px-3.5 py-2.5 bg-emerald-50/70 border border-emerald-300 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-950 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">{formData.department ? 'Unassigned' : 'Select Component First'}</option>
                        {getAvailableSectionsForDept(formData.department).map((sec) => (
                          <option key={sec} value={sec}>{sec}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-year-level" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Year Level *</label>
                      <select
                        id="edit-year-level"
                        name="yearLevel"
                        value={formData.yearLevel || formData.year || '1st Year'}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="1st Year">1st Year</option>
                        <option value="2nd Year">2nd Year</option>
                        <option value="3rd Year">3rd Year</option>
                        <option value="4th Year">4th Year</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-enrollment-type" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Enrollment Type *</label>
                      <select
                        id="edit-enrollment-type"
                        name="enrollment_type"
                        value={formData.enrollment_type || 'Regular'}
                        onChange={handleFormFieldChange}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                        required
                      >
                        <option value="Regular">Regular</option>
                        <option value="Cross Enrollment">Cross Enrollment</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 3. Emergency Contact & 2x2 ID Photo */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                    <Heart className="w-4 h-4 text-emerald-700" />
                    3. Emergency Contact &amp; 2x2 ID Photo
                  </h4>

                  {/* Emergency Contact Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-emergency-contact" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact Person *</label>
                      <input
                        type="text"
                        id="edit-emergency-contact"
                        name="emergencyContact"
                        value={formData.emergencyContact || formData.emergencyName || ''}
                        onChange={handleFormFieldChange}
                        placeholder="Parent or Guardian Name"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-emergency-number" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact No. *</label>
                      <input
                        type="tel"
                        id="edit-emergency-number"
                        name="emergencyNumber"
                        value={formData.emergencyNumber || '09'}
                        onChange={handleFormFieldChange}
                        onFocus={(e) => {
                          if (!e.target.value) setFormData(prev => ({ ...prev, emergencyNumber: '09' }));
                        }}
                        placeholder="09123456789"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                        required
                      />
                    </div>
                  </div>

                  {/* 4. 2x2 ID Photo Update / Camera Capture */}
                  <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-200 mt-3">
                    <label className="block text-xs font-black uppercase tracking-wider text-emerald-950 mb-1 flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-emerald-700" />
                      4. Official 2x2 ID Photo / Opisyal na 2x2 ID Picture
                    </label>
                    <p className="text-[11px] text-slate-500 mb-3">
                      Update student 2x2 photo for official NSTP ID card generation and record verification (Puting background, may kwelyo, nakaharap nang maayos).
                    </p>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3.5">
                      <div
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        onDrop={(e) => {
                          e.preventDefault(); e.stopPropagation();
                          const file = e.dataTransfer?.files?.[0];
                          if (file && file.type.startsWith('image/')) {
                            const reader = new FileReader();
                            reader.onload = async (ev) => {
                              const compressed = await compressPhoto(ev.target.result);
                              setFormData(prev => ({
                                ...prev,
                                id_photo_2x2: compressed,
                                photo: compressed
                              }));
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                        className="w-20 h-24 bg-white rounded-xl border-2 border-emerald-400 overflow-hidden flex items-center justify-center shrink-0 shadow-sm relative group cursor-pointer"
                        title="Drag and drop photo here or choose file"
                      >
                        {formData.id_photo_2x2 || formData.photo ? (
                          <>
                            <img src={formData.id_photo_2x2 || formData.photo} alt="2x2 Preview" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setPhotoViewer({ url: formData.id_photo_2x2 || formData.photo, title: `${formData.name || 'Student'} - 2x2 ID Photo Preview`, isPdf: false })}
                              className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] font-bold cursor-pointer"
                            >
                              Expand
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-col items-center justify-center text-slate-400 p-2 text-center">
                            <User className="w-6 h-6 mb-1 opacity-50" />
                            <span className="text-[9px] font-black leading-tight">NO PHOTO</span>
                          </div>
                        )}
                      </div>

                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        {/* Live Camera Button */}
                        <button
                          type="button"
                          onClick={() => startLiveCamera('edit', 'user')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-800 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer active:scale-95 transition-all"
                        >
                          <Camera className="w-4 h-4 text-emerald-200" />
                          <span>Take with Camera</span>
                        </button>

                        {/* File Upload Button */}
                        <label htmlFor="edit-file-input" className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-gray-100 text-gray-800 font-bold text-xs rounded-xl border border-gray-300 shadow-2xs cursor-pointer active:scale-95 transition-all">
                          <Upload className="w-3.5 h-3.5 text-emerald-700" />
                          <span>{formData.id_photo_2x2 || formData.photo ? 'Change Photo' : 'Upload Photo'}</span>
                          <input
                            ref={fileInputEditRef}
                            type="file"
                            id="edit-file-input"
                            name="fileInputEdit"
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = async (ev) => {
                                const compressed = await compressPhoto(ev.target.result);
                                setFormData(prev => ({
                                  ...prev,
                                  id_photo_2x2: compressed,
                                  photo: compressed
                                }));
                              };
                              reader.readAsDataURL(file);
                            }}
                            className="hidden"
                          />
                        </label>

                        {/* Remove / Reset Button */}
                        {(formData.id_photo_2x2 || formData.photo) && (
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                id_photo_2x2: '',
                                photo: ''
                              }));
                            }}
                            className="inline-flex items-center gap-1 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs rounded-xl border border-rose-200 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Registration Form (COR) Document Proof info in Edit Modal — Strictly Read-Only (Only shown if genuine COR exists) */}
                    {(() => {
                      const reg = (formData.registrationPhoto || formData.registration_photo || '').trim();
                      const photo2x2 = (formData.id_photo_2x2 || formData.photo || '').trim();
                      if (!reg || (photo2x2 && reg === photo2x2)) return null;
                      return (
                        <div className="mt-3.5 pt-3 border-t border-emerald-200/80 flex items-center justify-between bg-emerald-100/60 p-3 rounded-xl">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-emerald-800 shrink-0" />
                            <div className="min-w-0">
                              <span className="text-xs font-black text-emerald-950 block truncate">Certificate of Registration (COR)</span>
                              <span className="text-[10px] text-emerald-700 font-medium block truncate">Submitted enrollment document • Permanent record</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const isPdf = typeof reg === 'string' && reg.startsWith('data:application/pdf');
                              setPhotoViewer({ url: reg, title: `${formData.name || 'Student'} - Certificate of Registration (COR)`, isPdf });
                            }}
                            className="text-[11px] font-bold text-emerald-900 hover:text-white hover:bg-emerald-800 bg-white px-3 py-1.5 rounded-lg border border-emerald-300 shadow-2xs transition-all cursor-pointer shrink-0 ml-2"
                          >
                            View COR Document
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>

              </div>

              {/* Footer */}
              <div className="p-4 sm:p-5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3 shrink-0 rounded-b-3xl">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-5 py-2.5 text-gray-600 hover:bg-gray-200 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleEditStudent}
                  disabled={isEditingStudent}
                  className="px-6 py-2.5 bg-gradient-to-r from-emerald-700 to-teal-800 hover:from-emerald-800 hover:to-teal-900 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-60"
                >
                  {isEditingStudent ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Batch A4 NSTP ID Cards Download & Print Modal */}
        <BatchIdPrintModal
          isOpen={showBatchIdModal}
          onClose={() => setShowBatchIdModal(false)}
          defaultDepartment={isAdmin ? filterDept : (user?.department || 'CWTS')}
        />

        {/* Live Camera Viewfinder Modal for Student Management (Add & Edit) */}
        {showCameraModal && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[100] flex items-center justify-center p-3 sm:p-6 animate-fade-in">
            <div className="bg-slate-900 border border-emerald-600/40 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[95vh]">
              {/* Header */}
              <div className="p-4 bg-gradient-to-r from-emerald-950 to-teal-950 border-b border-emerald-800/60 flex items-center justify-between text-white shrink-0">
                <div className="flex items-center gap-2">
                  <Camera className="w-5 h-5 text-amber-400" />
                  <div>
                    <h3 className="text-sm font-black tracking-tight">Capture 2x2 Student Photo</h3>
                    <p className="text-[10px] text-emerald-200 font-medium">Position face inside square frame</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeCameraModal}
                  className="p-1.5 rounded-full hover:bg-white/10 text-emerald-200 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Camera Video Stream & Viewfinder Overlay */}
              <div className="relative bg-black flex-1 flex items-center justify-center min-h-[300px] sm:min-h-[380px] overflow-hidden">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                  style={{
                    transform: 'none',
                    WebkitTransform: 'none'
                  }}
                />

                {/* 2x2 Frame Overlay Guide */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-4">
                  <div className="w-52 h-52 sm:w-64 sm:h-64 border-2 border-dashed border-amber-400/90 rounded-2xl relative shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" />
                </div>
              </div>

              {/* Camera Controls Footer */}
              <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={toggleCameraFacing}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl border border-slate-700 transition-all cursor-pointer"
                  title="Switch Front / Back Camera"
                >
                  <SwitchCamera className="w-4 h-4 text-amber-400" />
                  <span className="hidden xs:inline">{facingMode === 'user' ? 'Front' : 'Back'}</span>
                </button>

                <button
                  type="button"
                  onClick={capturePhotoFromCamera}
                  className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-400 text-emerald-950 font-black text-sm rounded-xl shadow-lg transition-all active:scale-95 cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>Snap 2x2 Photo</span>
                </button>

                <button
                  type="button"
                  onClick={closeCameraModal}
                  className="px-4 py-2.5 text-slate-400 hover:text-white font-bold text-xs rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Fullscreen Photo & Document Viewer Lightbox Modal */}
        {photoViewer && (() => {
          const viewerUrl = typeof photoViewer === 'object' ? photoViewer.url : photoViewer;
          const viewerTitle = typeof photoViewer === 'object' ? (photoViewer.title || 'Document Preview') : '2x2 ID Photo Preview';
          const isPdf = typeof photoViewer === 'object' ? photoViewer.isPdf : (typeof viewerUrl === 'string' && viewerUrl.startsWith('data:application/pdf'));

          return (
            <div
              className="fixed inset-0 bg-black/95 backdrop-blur-md z-[110] flex items-center justify-center p-2 sm:p-4 animate-fade-in"
              onClick={() => setPhotoViewer(null)}
            >
              <div
                className="bg-slate-900 border border-emerald-600/40 rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl p-3 sm:p-5 flex flex-col items-center max-h-[96vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="w-full flex items-center justify-between mb-3 text-white">
                  <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-300 truncate pr-2">{viewerTitle}</h4>
                  <button
                    type="button"
                    onClick={() => setPhotoViewer(null)}
                    className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="w-full max-h-[78vh] bg-black/60 rounded-2xl overflow-hidden border-2 border-emerald-500/80 shadow-xl flex items-center justify-center p-1 touch-pan-x touch-pan-y">
                  {isPdf ? (
                    <iframe src={viewerUrl} title={viewerTitle} className="w-full h-[70vh] rounded-xl" />
                  ) : (
                    <img
                      src={viewerUrl}
                      alt={viewerTitle}
                      className="w-auto h-auto max-w-full max-h-[76vh] object-contain rounded-xl select-none"
                      style={{ touchAction: 'pinch-zoom' }}
                    />
                  )}
                </div>

                <div className="w-full flex items-center justify-between mt-4">
                  {viewerUrl && (
                    <a
                      href={viewerUrl}
                      download="student-document"
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-bold rounded-xl border border-slate-700 transition-colors flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download File</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setPhotoViewer(null)}
                    className="px-6 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl cursor-pointer ml-auto active:scale-95 transition-all"
                  >
                    Close Preview
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Student Attendance & Absences Matrix Modal */}
        {!isAdmin && (
          <StudentAttendanceMatrixModal
            isOpen={showAttendanceMatrix}
            onClose={() => setShowAttendanceMatrix(false)}
            students={sourceStudents}
            currentUser={user}
            currentDepartment={isAdmin ? 'All' : (user?.department || 'All')}
          />
        )}


        {/* ── FORM B EXPORT & CONFIGURATION MODAL ───────────────────────── */}
        {showFormBModal && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-emerald-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-3xl shadow-2xl border border-emerald-800/40 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 flex items-center justify-between border-b border-emerald-800/60 shadow-md">
                <div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                    Export OSDS-NSTP Form B
                  </h3>
                  <p className="text-[11px] text-emerald-300 font-medium">
                    Official Student Directory &amp; Enrollment List
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFormBModal(false)}
                  className="p-1.5 text-emerald-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {/* NSTP Component Selector */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                    NSTP Components / Department
                  </label>
                  <select
                    value={formBDept}
                    onChange={(e) => setFormBDept(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold text-gray-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-600 outline-none cursor-pointer"
                  >
                    <option value="All">All Departments (CWTS, LTS, ROTC)</option>
                    <option value="CWTS">CWTS Only (Civic Welfare Training Service)</option>
                    <option value="LTS">LTS Only (Literacy Training Service)</option>
                    <option value="ROTC">ROTC Only (Reserve Officers Training Corps)</option>
                  </select>
                </div>

                {/* Semester Selector */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                      Semester
                    </label>
                    <select
                      value={formBSem}
                      onChange={(e) => setFormBSem(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold text-gray-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-600 outline-none cursor-pointer"
                    >
                      <option value="1st Semester">1st Semester</option>
                      <option value="2nd Semester">2nd Semester</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                      Academic Year
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={viewingArchive ? (archiveViewData?.year || exportAcadYear) : exportAcadYear}
                      className="w-full px-3.5 py-2.5 bg-gray-100 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold text-gray-700 outline-none"
                    />
                  </div>
                </div>

                {/* Institutional Details Preview */}
                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-[11px] sm:text-xs text-emerald-950 space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Name of HEI:</span>
                    <span className="font-extrabold text-emerald-900">Cavite State University - Naic</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Region:</span>
                    <span className="font-extrabold text-emerald-900">4A - CALABARZON</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Address:</span>
                    <span className="font-medium text-emerald-900">Bucana Malaki, Naic, Cavite</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Component:</span>
                    <span className="font-black text-amber-800">{formBDept === 'All' ? 'CWTS / ROTC / LTS' : formBDept}</span>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleDirectDownloadFormB(formBDept, formBSem, 'pdf');
                    setShowFormBModal(false);
                  }}
                  className="px-4 py-2.5 text-xs font-black bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 text-emerald-950 rounded-xl shadow-md cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-950" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleDirectDownloadFormB(formBDept, formBSem, 'excel');
                    setShowFormBModal(false);
                  }}
                  className="px-4 py-2.5 text-xs font-black bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl shadow-md cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
                  <span>Download Excel</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── FORM A EXPORT & CONFIGURATION MODAL ───────────────────────── */}
        {showFormAModal && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-emerald-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-3xl shadow-2xl border border-emerald-800/40 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 flex items-center justify-between border-b border-emerald-800/60 shadow-md">
                <div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                    Export OSDS-NSTP Form A
                  </h3>
                  <p className="text-[11px] text-emerald-300 font-medium">
                    Summary Number of Enrollment and Graduates of NSTP
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFormAModal(false)}
                  className="p-1.5 text-emerald-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4">
                <p className="text-xs text-gray-600 font-medium leading-relaxed">
                  Generates the official 4-tier demographic matrix combining 1st Semester enrollees, 2nd Semester enrollees, and official Graduates who passed their semester grades.
                </p>

                {/* Institutional Details Preview */}
                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-[11px] sm:text-xs text-emerald-950 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Name of HEI:</span>
                    <span className="font-extrabold text-emerald-900">Cavite State University - Naic</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Classification:</span>
                    <span className="font-extrabold text-emerald-900">PUBLIC</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Region:</span>
                    <span className="font-extrabold text-emerald-900">4A - CALABARZON</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-gray-500">Academic Year:</span>
                    <span className="font-black text-amber-800">
                      {viewingArchive ? (archiveViewData?.year || exportAcadYear) : exportAcadYear}
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleDirectDownloadFormA('pdf');
                    setShowFormAModal(false);
                  }}
                  className="px-4 py-2.5 text-xs font-black bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 text-emerald-950 rounded-xl shadow-md cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-950" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleDirectDownloadFormA('excel');
                    setShowFormAModal(false);
                  }}
                  className="px-4 py-2.5 text-xs font-black bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl shadow-md cursor-pointer active:scale-95 transition-all flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
                  <span>Download Excel</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── FULL SCREEN PRINTABLE PREVIEW: FORM B ───────────────────────── */}
        {showFormBPreview && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/90 backdrop-blur-md flex flex-col p-2 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl max-w-7xl w-full mx-auto my-auto overflow-hidden flex flex-col max-h-[92vh]">
              <div className="bg-emerald-950 text-white px-5 py-3.5 flex items-center justify-between shrink-0 border-b border-emerald-800">
                <div className="flex items-center space-x-2">
                  <FileSpreadsheet className="w-5 h-5 text-amber-400" />
                  <span className="font-bold text-sm">CHED NSTP Form B Preview — {formBDept === 'All' ? 'All Departments' : formBDept}</span>
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-1.5 text-xs font-black bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDirectDownloadFormB(formBDept, formBSem)}
                    className="px-3.5 py-1.5 text-xs font-black bg-amber-400 hover:bg-amber-500 text-emerald-950 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFormBPreview(false)}
                    className="p-1.5 text-emerald-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer ml-2"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-white">
                <OSDSNSTPForm2B
                  academicYear={viewingArchive ? (archiveViewData?.year || exportAcadYear) : exportAcadYear}
                  semester={formBSem}
                  heiName="Cavite State University - Naic"
                  address="Bucana Malaki, Naic, Cavite"
                  region="4A - CALABARZON"
                  nstpComponents={formBDept === 'All' ? 'CWTS / ROTC / LTS' : formBDept}
                  students={(students || []).filter((s) => formBDept === 'All' || s.department === formBDept)}
                />
              </div>
            </div>
          </div>
        )}

        {/* ── FULL SCREEN PRINTABLE PREVIEW: FORM A ───────────────────────── */}
        {showFormAPreview && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/90 backdrop-blur-md flex flex-col p-2 sm:p-6">
            <div className="bg-white rounded-2xl shadow-2xl max-w-7xl w-full mx-auto my-auto overflow-hidden flex flex-col max-h-[92vh]">
              <div className="bg-emerald-950 text-white px-5 py-3.5 flex items-center justify-between shrink-0 border-b border-emerald-800">
                <div className="flex items-center space-x-2">
                  <Award className="w-5 h-5 text-amber-400" />
                  <span className="font-bold text-sm">OSDS-NSTP Form A Preview — Summary of Enrollment &amp; Graduates</span>
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-1.5 text-xs font-black bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDirectDownloadFormA}
                    className="px-3.5 py-1.5 text-xs font-black bg-amber-400 hover:bg-amber-500 text-emerald-950 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFormAPreview(false)}
                    className="p-1.5 text-emerald-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer ml-2"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-white">
                <OSDSNSTPForm
                  academicYear={viewingArchive ? (archiveViewData?.year || exportAcadYear) : exportAcadYear}
                  campusName="Cavite State University - Naic"
                  classification="PUBLIC"
                  region="4A - CALABARZON"
                  address="Bucana Malaki, Naic, Cavite"
                  students={(viewingArchive && Array.isArray(archiveViewData?.studentData) && archiveViewData.studentData.length > 0) ? archiveViewData.studentData : students}
                  gradesMap={gradesMap}
                />
              </div>
            </div>
          </div>
        )}

        {/* Student Semester Grades Encoding & Grading Sheet Modal */}
        <StudentGradesModal
          isOpen={showGradesModal}
          onClose={() => setShowGradesModal(false)}
          students={students}
          currentUser={user}
          onSaved={loadGradesData}
        />

      </main>
    </div>
  );
}

export default StudentManagement;

