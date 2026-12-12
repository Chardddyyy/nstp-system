import { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ArrowLeft, CheckCircle, X, FileText, Shield, ShieldCheck, Eye, AlertCircle, AlertTriangle, Upload, Camera, Trash2, SwitchCamera, User, GraduationCap, Award, Phone, Heart, FileCheck, Check, Clock, Calendar, RotateCcw, ChevronUp, ChevronDown, ExternalLink } from 'lucide-react';
import { calculateEnrollmentStatus, syncEnrollmentScheduleFromServer } from '../utils/enrollmentSchedule';
import { analyzeDocumentFile } from '../utils/documentValidation';

function Enrollment() {
  const navigate = useNavigate();
  const { submitEnrollment, showToast: authShowToast } = useAuth();
  const showToast = useCallback((message, type = 'error') => {
    if (authShowToast) {
      authShowToast(message, type);
    }
  }, [authShowToast]);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Live Enrollment Schedule Status State
  const [enrollmentStatus, setEnrollmentStatus] = useState(() => calculateEnrollmentStatus());

  useEffect(() => {
    syncEnrollmentScheduleFromServer().then(st => {
      if (st) setEnrollmentStatus(st);
    });
    const updateSchedule = () => setEnrollmentStatus(calculateEnrollmentStatus());
    window.addEventListener('nstp_enrollment_schedule_changed', updateSchedule);
    const interval = setInterval(updateSchedule, 10000);
    return () => {
      window.removeEventListener('nstp_enrollment_schedule_changed', updateSchedule);
      clearInterval(interval);
    };
  }, []);
  // Fresh clean state without saving or autofilling previous inputs
  const [formData, setFormData] = useState({
    lastName: '',
    firstName: '',
    middleName: '',
    suffix: '',
    studentId: '',
    street: '',
    municipality: '',
    province: '',
    program: '',
    yearLevel: '',
    section: '',
    enrollmentType: 'Regular',
    nstpComponent: '',
    birthMonth: '',
    birthDay: '',
    birthYear: '',
    age: '',
    civilStatus: '',
    sex: '',
    height: '',
    weight: '',
    bloodType: '',
    contactNumber: '',
    email: '',
    facebookAccount: '',
    registeredVoter: '',
    emergencyContact: '',
    emergencyNumber: ''
  });

  const [heightUnit, setHeightUnit] = useState('cm');
  const [heightInput, setHeightInput] = useState('');
  const [weightUnit, setWeightUnit] = useState('kg');
  const [weightInput, setWeightInput] = useState('');

  // Prior Enrollment / Archive Eligibility Protection State
  const [eligibilityNotice, setEligibilityNotice] = useState('');
  const [eligibilityField, setEligibilityField] = useState(null); // 'studentId' | 'email' | 'both' | null
  const [isCheckingEligibility, setIsCheckingEligibility] = useState(false);

  // Real-time verification against Active Batch, Archives, and Previous Enrollments
  useEffect(() => {
    const sid = (formData.studentId || '').replace(/\D/g, '').trim();
    const email = (formData.email || '').trim();

    if (sid.length < 8 && !email.includes('@')) {
      setEligibilityNotice('');
      setEligibilityField(null);
      return;
    }

    const timer = setTimeout(async () => {
      if (sid.length >= 8 || (email.includes('@') && email.includes('.'))) {
        try {
          setIsCheckingEligibility(true);
          const query = new URLSearchParams();
          if (sid.length >= 8) query.append('studentId', sid);
          if (email.includes('@')) query.append('email', email);
          const res = await fetch(`/api/enrollments/check-eligibility?${query.toString()}`);
          const data = await res.json();
          if (data && data.eligible === false) {
            const rawMsg = data.message || '';
            const cField = data.conflictField || (
              rawMsg.toLowerCase().includes('email') && !rawMsg.toLowerCase().includes('student')
                ? 'email'
                : rawMsg.toLowerCase().includes('student') && !rawMsg.toLowerCase().includes('email')
                  ? 'studentId'
                  : 'both'
            );
            setEligibilityNotice(rawMsg);
            setEligibilityField(cField);

            setErrors(prev => {
              const next = { ...prev };
              if (cField === 'email') {
                next.email = rawMsg;
                if (next.studentId && (next.studentId.includes('Bawal mag-enroll') || next.studentId.includes('Hindi na maaaring') || next.studentId.includes('application'))) {
                  delete next.studentId;
                }
              } else if (cField === 'studentId') {
                next.studentId = rawMsg;
                if (next.email && (next.email.includes('Bawal mag-enroll') || next.email.includes('Hindi na maaaring') || next.email.includes('application'))) {
                  delete next.email;
                }
              } else {
                next.studentId = rawMsg;
                next.email = rawMsg;
              }
              return next;
            });
          } else {
            setEligibilityNotice('');
            setEligibilityField(null);
            setErrors(prev => {
              const next = { ...prev };
              if (next.studentId && (next.studentId.includes('Bawal mag-enroll') || next.studentId.includes('Hindi na maaaring') || next.studentId.includes('application'))) {
                delete next.studentId;
              }
              if (next.email && (next.email.includes('Bawal mag-enroll') || next.email.includes('Hindi na maaaring') || next.email.includes('application'))) {
                delete next.email;
              }
              return next;
            });
          }
        } catch (_) {
        } finally {
          setIsCheckingEligibility(false);
        }
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [formData.studentId, formData.email]);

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

  const [errors, setErrors] = useState({});
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(true);
  const [privacyCheckbox, setPrivacyCheckbox] = useState(false);
  const [pendingTrack, setPendingTrack] = useState(null);
  const [errorBanner, setErrorBanner] = useState([]);
  const errorTimerRef = useRef(null);

  const [registrationPhoto, setRegistrationPhoto] = useState(null);
  const [idPhoto2x2, setIdPhoto2x2] = useState(null);
  const photoInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const idPhotoInputRef = useRef(null);
  const idCameraInputRef = useRef(null);

  // Full Photo Inspection & Lightbox Modal State
  const [previewPhotoModal, setPreviewPhotoModal] = useState(null);
  const [showSampleCorModal, setShowSampleCorModal] = useState(false);
  const [corGuideAction, setCorGuideAction] = useState('file'); // 'file' or 'camera'
  const [showSample2x2Modal, setShowSample2x2Modal] = useState(false);
  const [photoGuideAction, setPhotoGuideAction] = useState('file'); // 'file' or 'camera'
  const [corUploadWarning, setCorUploadWarning] = useState('');
  const [isDraggingCor, setIsDraggingCor] = useState(false);
  const [isDraggingIdPhoto, setIsDraggingIdPhoto] = useState(false);

  // Live Camera Capture Modal State & WebRTC Refs
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraTarget, setCameraTarget] = useState('regform'); // 'regform' or 'idphoto'
  const [facingMode, setFacingMode] = useState('environment'); // 'environment' or 'user'
  const videoRef = useRef(null);
  const idPhotoGuideBoxRef = useRef(null);
  const streamRef = useRef(null);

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

  useEffect(() => {
    if (showCameraModal) {
      const orig = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = orig;
      };
    }
  }, [showCameraModal]);

  const triggerCorAction = (action = 'file') => {
    setCorGuideAction(action);
    setShowSampleCorModal(true);
  };

  const confirmCorAction = () => {
    setShowSampleCorModal(false);
    if (corGuideAction === 'camera') {
      startLiveCamera('regform');
    } else {
      photoInputRef.current?.click();
    }
  };

  const trigger2x2Action = (action = 'file') => {
    setPhotoGuideAction(action);
    setShowSample2x2Modal(true);
  };

  const confirm2x2Action = () => {
    setShowSample2x2Modal(false);
    if (photoGuideAction === 'camera') {
      startLiveCamera('idphoto', 'user');
    } else {
      idPhotoInputRef.current?.click();
    }
  };

  const startLiveCamera = async (target = 'regform', preferredFacing = 'environment') => {
    try {
      setCameraTarget(target);
      setFacingMode(preferredFacing);
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
      streamRef.current = stream;
      setShowCameraModal(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(e => console.warn('Video play error:', e));
        }
      }, 100);
    } catch (err) {
      console.warn('Live camera access failed or fallback needed:', err);
      if (target === 'idphoto' && idCameraInputRef.current) {
        idCameraInputRef.current.click();
      } else if (cameraInputRef.current) {
        cameraInputRef.current.click();
      }
    }
  };

  const toggleCameraFacing = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    startLiveCamera(cameraTarget, nextMode);
  };

  const capturePhotoFromCamera = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;

    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;

    if (cameraTarget === 'idphoto') {
      // Calculate exact pixel-perfect crop matching the on-screen guide box
      let srcX = 0, srcY = 0, srcW = rawW, srcH = rawH;

      if (idPhotoGuideBoxRef.current && video) {
        const guideRect = idPhotoGuideBoxRef.current.getBoundingClientRect();
        const videoRect = video.getBoundingClientRect();

        if (videoRect.width > 0 && videoRect.height > 0) {
          const scale = Math.max(rawW / videoRect.width, rawH / videoRect.height);
          const displayedW = rawW / scale;
          const displayedH = rawH / scale;
          const offsetX = (videoRect.width - displayedW) / 2;
          const offsetY = (videoRect.height - displayedH) / 2;

          srcX = Math.max(0, (guideRect.left - videoRect.left - offsetX) * scale);
          srcY = Math.max(0, (guideRect.top - videoRect.top - offsetY) * scale);
          srcW = Math.min(rawW - srcX, guideRect.width * scale);
          srcH = Math.min(rawH - srcY, guideRect.height * scale);
        }
      }

      // Fallback to center square if bounding rect was unavailable
      if (!srcW || !srcH || srcW <= 10 || srcH <= 10) {
        const size = Math.min(rawW, rawH);
        srcX = (rawW - size) / 2;
        srcY = (rawH - size) / 2;
        srcW = size;
        srcH = size;
      }

      const targetSize = 400; // Crisp 400x400 square for digital ID card (~30KB payload)
      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetSize, targetSize);

      // What the user sees on screen inside the guide box is drawn directly
      ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, targetSize, targetSize);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
      setIdPhoto2x2(dataUrl);
      if (errors.idPhoto2x2) setErrors(prev => ({ ...prev, idPhoto2x2: '' }));
    } else {
      // Normal HD Document / COR Capture (Optimized for weak cellular data: ~60KB)
      const MAX = 850;
      let w = rawW, h = rawH;
      if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
      if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      if (facingMode === 'user') {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, w, h);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
      setRegistrationPhoto(dataUrl);
      if (errors.registrationPhoto) setErrors(prev => ({ ...prev, registrationPhoto: '' }));
    }
    closeCameraModal();
  };

  // ── Weak Internet & Auto-Save Draft System ──────────────────────────────────
  const DRAFT_STORAGE_KEY = 'nstp_enrollment_draft_v2';
  const [draftPromptVisible, setDraftPromptVisible] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isSlowConnection, setIsSlowConnection] = useState(() => {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return Boolean(conn?.saveData || (conn?.effectiveType && ['slow-2g', '2g', '3g'].includes(conn.effectiveType)));
  });
  const [submitStatusMessage, setSubmitStatusMessage] = useState('');
  const [submitErrorNotice, setSubmitErrorNotice] = useState('');

  // Detect network conditions (online, offline, slow 2G/3G)
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (typeof showToast === 'function') {
        showToast('Internet connection restored.', 'success');
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (typeof showToast === 'function') {
        showToast('Internet connection lost. Your filled form data is safely saved on your device.', 'error');
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.addEventListener) {
      const updateConn = () => {
        setIsSlowConnection(Boolean(conn.saveData || (conn.effectiveType && ['slow-2g', '2g', '3g'].includes(conn.effectiveType))));
      };
      conn.addEventListener('change', updateConn);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
        conn.removeEventListener('change', updateConn);
      };
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [showToast]);

  // Check for saved draft on initial mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem('enrollmentFormData');
      if (saved) {
        const parsed = JSON.parse(saved);
        const data = parsed.formData || parsed;
        const hasMeaningfulData = Boolean(
          data.lastName || data.firstName || data.studentId || data.email || data.contactNumber
        );
        if (hasMeaningfulData) {
          setDraftPromptVisible(true);
        }
      }
    } catch (_) { }
  }, []);

  // Auto-save form inputs continuously so nothing is ever lost on page refresh or mobile drop
  useEffect(() => {
    const hasAnyField = Boolean(
      formData.lastName || formData.firstName || formData.studentId || formData.email || formData.contactNumber || formData.program
    );
    if (!hasAnyField) return;

    const timer = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
          formData,
          heightInput,
          heightUnit,
          weightInput,
          weightUnit,
          savedAt: Date.now()
        }));
      } catch (_) { }
    }, 400);

    return () => clearTimeout(timer);
  }, [formData, heightInput, heightUnit, weightInput, weightUnit]);

  const handleRestoreDraft = () => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY) || localStorage.getItem('enrollmentFormData');
      if (saved) {
        const parsed = JSON.parse(saved);
        const data = parsed.formData || parsed;
        setFormData(prev => ({ ...prev, ...data }));
        if (parsed.heightInput) setHeightInput(parsed.heightInput);
        if (parsed.heightUnit) setHeightUnit(parsed.heightUnit);
        if (parsed.weightInput) setWeightInput(parsed.weightInput);
        if (parsed.weightUnit) setWeightUnit(parsed.weightUnit);
        setDraftPromptVisible(false);
        showToast('Your previous draft has been restored! You may now continue.', 'success');
      }
    } catch (e) {
      console.warn('Restore draft error:', e);
    }
  };

  const handleStartFresh = () => {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    localStorage.removeItem('enrollmentFormData');
    setFormData({
      lastName: '', firstName: '', middleName: '', suffix: '', studentId: '',
      street: '', municipality: '', province: '',
      program: '', yearLevel: '', section: '', enrollmentType: 'Regular', nstpComponent: '',
      birthMonth: '', birthDay: '', birthYear: '', age: '', civilStatus: '', sex: '',
      height: '', weight: '', bloodType: '', contactNumber: '', email: '',
      facebookAccount: '', registeredVoter: '', emergencyContact: '', emergencyNumber: ''
    });
    setHeightInput('');
    setWeightInput('');
    setRegistrationPhoto(null);
    setIdPhoto2x2(null);
    setErrors({});
    setAgreedToTerms(false);
    setDraftPromptVisible(false);
    showToast('Form has been cleared. You may now start fresh.', 'info');
  };


  // Refs for auto-focus functionality
  const fieldRefs = useRef({});

  useEffect(() => {
    return () => { if (errorTimerRef.current) clearTimeout(errorTimerRef.current); };
  }, []);

  const showErrorBanner = (errorMap) => {
    const msgs = Object.values(errorMap).filter(Boolean);
    setErrorBanner(msgs);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setErrorBanner([]), 5000);
  };

  const validateForm = () => {
    const newErrors = {};

    // Auto-calculate age if missing before validation
    if (!formData.age || formData.age.toString().trim() === '') {
      const m = parseInt(formData.birthMonth, 10);
      const d = parseInt(formData.birthDay, 10);
      let yStr = String(formData.birthYear || '').trim();
      let y = parseInt(yStr, 10);
      if (yStr.length === 2 && y >= 0) y = y <= 30 ? 2000 + y : 1900 + y;
      if (m && d && y && m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= new Date().getFullYear()) {
        const birth = new Date(y, m - 1, d);
        if (!isNaN(birth.getTime())) {
          const today = new Date();
          let calcAge = today.getFullYear() - birth.getFullYear();
          const mDiff = today.getMonth() - birth.getMonth();
          if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) calcAge--;
          if (calcAge >= 0 && calcAge <= 120) {
            formData.age = calcAge.toString();
          }
        }
      }
    }

    // Required fields validation (All fields required except middleName)
    const requiredFields = [
      'lastName', 'firstName', 'studentId', 'street', 'municipality', 'province', 'email',
      'program', 'yearLevel', 'section', 'nstpComponent',
      'birthMonth', 'birthDay', 'birthYear', 'age', 'civilStatus', 'sex', 'registeredVoter',
      'height', 'weight', 'bloodType', 'contactNumber', 'facebookAccount',
      'emergencyContact', 'emergencyNumber'
    ];

    requiredFields.forEach(field => {
      const value = formData[field];
      if (!value || (typeof value === 'string' && value.trim() === '')) {
        newErrors[field] = 'This field is required';
      }
    });

    // Name validations — letters only, strictly no numbers
    if (formData.lastName && /[0-9]/.test(formData.lastName)) {
      newErrors.lastName = 'Last Name must only contain letters (no numbers)';
    }
    if (formData.firstName && /[0-9]/.test(formData.firstName)) {
      newErrors.firstName = 'First Name must only contain letters (no numbers)';
    }
    if (formData.middleName && /[0-9]/.test(formData.middleName)) {
      newErrors.middleName = 'Middle Name must only contain letters (no numbers)';
    }
    if (formData.emergencyContact && /[0-9]/.test(formData.emergencyContact)) {
      newErrors.emergencyContact = 'Emergency Contact Person must only contain letters (no numbers)';
    }

    // Address validations — municipality & province must only contain letters
    if (formData.municipality && /[0-9]/.test(formData.municipality)) {
      newErrors.municipality = 'Municipality / City must only contain letters (no numbers)';
    }
    if (formData.province && /[0-9]/.test(formData.province)) {
      newErrors.province = 'Province must only contain letters (no numbers)';
    }

    // Student ID - 8 to 12 digits + comprehensive troll protection
    const sidDigits = (formData.studentId || '').replace(/\D/g, '');
    if (formData.studentId) {
      const isTrollSid = (digits) => {
        if (!digits || digits.length < 8 || digits.length > 12) return true;
        // All same repeating digit (e.g. 00000000, 11111111, 22222222, 99999999)
        if (/^(\d)\1+$/.test(digits)) return true;
        // Sequential ascending/descending patterns
        const sequentialSpam = [
          '01234567', '12345678', '23456789', '34567890',
          '98765432', '87654321', '76543210',
          '123456789', '987654321', '1234567890', '0987654321',
          '11223344', '12121212', '123123123', '10101010', '01010101'
        ];
        if (sequentialSpam.some(p => digits.includes(p))) return true;
        // Obvious fake zeroes start/end
        if (/^0{3,}/.test(digits) || /0{6,}$/.test(digits)) return true;
        // Authentic CvSU Student Numbers start with '20' (e.g. 202410123, 202310456) or '19'
        if (!digits.startsWith('20') && !digits.startsWith('19')) return true;
        return false;
      };

      if (sidDigits.length < 8 || sidDigits.length > 12) {
        newErrors.studentId = sidDigits.length < 8
          ? `Student ID is too short — ${sidDigits.length} digit${sidDigits.length !== 1 ? 's' : ''} entered, need at least 8 digits`
          : `Student ID is too long — ${sidDigits.length} digit${sidDigits.length !== 1 ? 's' : ''} entered, max 12 digits`;
      } else if (isTrollSid(sidDigits)) {
        newErrors.studentId = 'Invalid Student ID — Please enter your authentic CvSU Student Number (e.g. 202410001).';
      } else if (eligibilityNotice && (eligibilityField === 'studentId' || eligibilityField === 'both' || !eligibilityField)) {
        newErrors.studentId = eligibilityNotice;
      }
    }

    // Email - Any valid email format (institutional or personal email accepted)
    if (formData.email) {
      const emailTrim = formData.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
        newErrors.email = 'Invalid email — please enter a valid email address (e.g. student@gmail.com)';
      } else if (eligibilityNotice && (eligibilityField === 'email' || eligibilityField === 'both')) {
        newErrors.email = eligibilityNotice;
      }
    }

    // Contact Number - 11 digits
    let cDigits = (formData.contactNumber || '').replace(/\D/g, '');
    if (cDigits.length === 12 && cDigits.startsWith('63')) cDigits = '0' + cDigits.slice(2);
    if (formData.contactNumber && cDigits.length !== 11) {
      newErrors.contactNumber = cDigits.length < 11
        ? `Contact Number is too short — ${cDigits.length} digit${cDigits.length !== 1 ? 's' : ''} entered, need 11`
        : `Contact Number is too long — ${cDigits.length} digit${cDigits.length !== 1 ? 's' : ''} entered, need 11`;
    }

    // Emergency Number - 11 digits
    let eDigits = (formData.emergencyNumber || '').replace(/\D/g, '');
    if (eDigits.length === 12 && eDigits.startsWith('63')) eDigits = '0' + eDigits.slice(2);
    if (formData.emergencyNumber && eDigits.length !== 11) {
      newErrors.emergencyNumber = eDigits.length < 11
        ? `Emergency Number is too short — ${eDigits.length} digit${eDigits.length !== 1 ? 's' : ''} entered, need 11`
        : `Emergency Number is too long — ${eDigits.length} digit${eDigits.length !== 1 ? 's' : ''} entered, need 11`;
    }

    // Birth Date validation
    if (formData.birthMonth && formData.birthDay && formData.birthYear) {
      const month = parseInt(formData.birthMonth, 10);
      const day = parseInt(formData.birthDay, 10);
      const year = parseInt(formData.birthYear, 10);

      if (isNaN(month) || month < 1 || month > 12) {
        newErrors.birthMonth = `Invalid month "${formData.birthMonth}" — must be 1 to 12`;
      }
      if (isNaN(day) || day < 1 || day > 31) {
        newErrors.birthDay = `Invalid day "${formData.birthDay}" — must be 1 to 31`;
      }
      if (isNaN(year) || year.toString().length !== 4) {
        newErrors.birthYear = `Invalid year "${formData.birthYear}" — must be a 4-digit year (e.g. 2005)`;
      }
    }

    // Registration photo (COR) required
    if (!registrationPhoto) {
      newErrors.registrationPhoto = 'Please upload a photo/file of your Certificate of Registration (COR)';
    }

    // 2x2 ID photo required
    if (!idPhoto2x2) {
      newErrors.idPhoto2x2 = 'Please upload your official 2x2 ID picture (White Background)';
    }

    // Terms and Privacy Policy agreement required
    if (!agreedToTerms) {
      newErrors.terms = 'You must review and consent to the Data Privacy Notice to submit';
      setShowTermsModal(true);
    }

    // Update state with errors
    setErrors(newErrors);

    // Auto-focus to first field with error
    if (Object.keys(newErrors).length > 0) {
      const firstErrorField = Object.keys(newErrors)[0];
      if (fieldRefs.current[firstErrorField]) {
        setTimeout(() => {
          fieldRefs.current[firstErrorField]?.focus();
        }, 0);
      }
    }

    // Return the errors object (not relying on state)
    return newErrors;
  };

  const handlePhotoChange = (e) => {
    const file = e?.target?.files?.[0] || (e instanceof File ? e : (e?.name ? e : null));
    if (!file) return;

    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      if (file.size > 15 * 1024 * 1024) {
        showToast('PDF file is too large (maximum 15 MB). Please select a smaller file or take a photo.', 'error');
        if (e?.target) e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const rawPdfData = ev.target.result;
        try {
          // Convert PDF page 1 to high-res JPEG image preview using PDF.js
          let pdfjs = window.pdfjsLib;
          if (!pdfjs) {
            await new Promise((resolve, reject) => {
              const script = document.createElement('script');
              script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
              script.onload = () => {
                if (window.pdfjsLib) {
                  window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                  resolve();
                } else reject(new Error('PDF.js unavailable'));
              };
              script.onerror = reject;
              document.head.appendChild(script);
            });
            pdfjs = window.pdfjsLib;
          }

          const base64 = rawPdfData.split(',')[1];
          const raw = atob(base64);
          const uint8 = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) uint8[i] = raw.charCodeAt(i);

          const pdf = await pdfjs.getDocument({ data: uint8 }).promise;
          const page = await pdf.getPage(1);
          const viewport = page.getViewport({ scale: 2.0 }); // 2x high resolution
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          const imgDataUrl = canvas.toDataURL('image/jpeg', 0.85);
          setRegistrationPhoto(imgDataUrl);
          setCorUploadWarning('');
        } catch (err) {
          console.warn('PDF to image preview conversion fallback:', err);
          setRegistrationPhoto(rawPdfData); // fallback to raw base64 PDF
          setCorUploadWarning('');
        }
        if (errors.registrationPhoto) setErrors(prev => ({ ...prev, registrationPhoto: '' }));
      };
      reader.readAsDataURL(file);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const MAX = isSlowConnection ? 800 : 850; // Ultra-fast lightweight document resolution (~40KB-70KB)
        let w = img.width, h = img.height;
        if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
        if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', isSlowConnection ? 0.60 : 0.65);
        setRegistrationPhoto(dataUrl);
        if (errors.registrationPhoto) setErrors(prev => ({ ...prev, registrationPhoto: '' }));

        // Smart check if uploaded image has paper document characteristics
        analyzeDocumentFile(dataUrl).then(res => {
          if (res.isSuspicious) {
            setCorUploadWarning('⚠️ Note: The uploaded image appears to be a portrait photo or selfie. Please ensure you upload your official paper Certificate of Registration (COR) to avoid application rejection.');
          } else {
            setCorUploadWarning('');
          }
        });
      };
      // Fallback for formats the browser can't decode in canvas (e.g. HEIC on desktop)
      img.onerror = () => {
        setRegistrationPhoto(ev.target.result);
        if (errors.registrationPhoto) setErrors(prev => ({ ...prev, registrationPhoto: '' }));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    if (e?.target) e.target.value = '';
  };

  const handleIdPhotoChange = (e) => {
    const file = e?.target?.files?.[0] || (e instanceof File ? e : (e?.name ? e : null));
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const TARGET = 400; // Standard 2x2 ID photo dimension (~30KB)
        // Crop 1:1 center-square for true 2x2 ID photo
        const size = Math.min(img.width, img.height);
        const srcX = (img.width - size) / 2;
        // For portrait photos (height > width), align slightly towards top (20%) to keep head & hair fully visible
        const srcY = img.height > img.width ? Math.max(0, (img.height - size) * 0.20) : (img.height - size) / 2;

        const canvas = document.createElement('canvas');
        canvas.width = TARGET;
        canvas.height = TARGET;
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, TARGET, TARGET);
        ctx.drawImage(img, srcX, srcY, size, size, 0, 0, TARGET, TARGET);

        setIdPhoto2x2(canvas.toDataURL('image/jpeg', 0.75));
        if (errors.idPhoto2x2) setErrors(prev => ({ ...prev, idPhoto2x2: '' }));
      };
      img.onerror = () => {
        setIdPhoto2x2(ev.target.result);
        if (errors.idPhoto2x2) setErrors(prev => ({ ...prev, idPhoto2x2: '' }));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    if (e?.target) e.target.value = '';
  };

  // Capitalize First Letter of Every Word (Upper Case Every Word only)
  const toTitleCase = (str) => {
    if (!str) return '';
    return str
      .split(' ')
      .map(word => word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : '')
      .join(' ');
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    let newValue = value;

    // Restrict input for specific fields
    if (name === 'studentId') {
      // Only allow digits, max 9
      newValue = value.replace(/\D/g, '').slice(0, 9);
    } else if (name === 'contactNumber' || name === 'emergencyNumber') {
      // Strictly ban letters and special characters - digits only, max 11
      newValue = value.replace(/\D/g, '').slice(0, 11);
    } else if (name === 'age') {
      // Only allow numbers
      newValue = value.replace(/\D/g, '');
    } else if (name === 'height' || name === 'weight') {
      // Handled separately by unit selection inputs
      newValue = value;
    } else if (name === 'bloodType') {
      newValue = value.toUpperCase().slice(0, 3);
    } else if (name === 'birthMonth') {
      // Only 1-12
      newValue = value.replace(/\D/g, '');
      if (newValue > 12) newValue = '12';
      if (newValue.startsWith('0') && newValue.length > 1) newValue = newValue.slice(1);
    } else if (name === 'birthDay') {
      // Only 1-31
      newValue = value.replace(/\D/g, '');
      if (newValue > 31) newValue = '31';
      if (newValue.startsWith('0') && newValue.length > 1) newValue = newValue.slice(1);
    } else if (name === 'birthYear') {
      // Only 4 digits
      newValue = value.replace(/\D/g, '').slice(0, 4);
    } else if (['firstName', 'lastName', 'middleName', 'emergencyContact'].includes(name)) {
      // Allow letters and eñe (ñ / Ñ); STRICTLY NO NUMBERS
      const cleanLetters = value.replace(/[0-9]/g, '').replace(/[^a-zA-ZñÑÀ-ÖØ-öø-ÿ.\s'-]/g, '');
      newValue = toTitleCase(cleanLetters);
    } else if (name === 'suffix') {
      newValue = value;
    } else if (['municipality', 'province'].includes(name)) {
      // Municipality and Province: STRICTLY NO NUMBERS
      const cleanLetters = value.replace(/[0-9]/g, '').replace(/[^a-zA-ZñÑÀ-ÖØ-öø-ÿ.\s'-]/g, '');
      newValue = toTitleCase(cleanLetters);
    } else if (name === 'street') {
      // Street / Barangay: allows numbers, letters, and standard address punctuation
      const cleanAddress = value.replace(/[^a-zA-Z0-9ñÑÀ-ÖØ-öø-ÿ\s.,'#-]/g, '');
      newValue = toTitleCase(cleanAddress);
    }

    const updatedFormData = { ...formData, [name]: newValue };
    setFormData(updatedFormData);

    // Clear error when user types and update the top banner
    if (errors[name]) {
      const newErrors = { ...errors, [name]: '' };
      setErrors(newErrors);
      const remaining = Object.values(newErrors).filter(Boolean);
      setErrorBanner(remaining);
      if (remaining.length === 0 && errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Prevent multiple submissions
    if (isSubmitting) return;

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      showErrorBanner(validationErrors);
      return;
    }

    setIsSubmitting(true);

    try {
      const cleanLastName = toTitleCase(formData.lastName.trim());
      const cleanFirstName = toTitleCase(formData.firstName.trim());
      const cleanMiddleName = toTitleCase((formData.middleName || '').trim());
      const cleanSuffix = (formData.suffix || '').trim();
      const cleanStreet = toTitleCase(formData.street.trim());
      const cleanMunicipality = toTitleCase(formData.municipality.trim());
      const cleanProvince = toTitleCase(formData.province.trim());
      const cleanEmergencyContact = toTitleCase(formData.emergencyContact.trim());

      const cleanStudentId = (formData.studentId || '').replace(/\D/g, '').trim();
      let cleanContact = (formData.contactNumber || '').replace(/\D/g, '').trim();
      if (cleanContact.length === 12 && cleanContact.startsWith('63')) cleanContact = '0' + cleanContact.slice(2);

      let cleanEmer = (formData.emergencyNumber || '').replace(/\D/g, '').trim();
      if (cleanEmer.length === 12 && cleanEmer.startsWith('63')) cleanEmer = '0' + cleanEmer.slice(2);

      const m = String(formData.birthMonth || '').padStart(2, '0');
      const d = String(formData.birthDay || '').padStart(2, '0');
      const y = String(formData.birthYear || '').trim();
      const cleanBirthDate = (y && m && d) ? `${y}-${m}-${d}` : null;

      const yrMatch = String(formData.yearLevel || '1st Year').match(/\d+/);
      const yrNum = yrMatch ? yrMatch[0] : '1';
      let secLetter = String(formData.section || 'A').toUpperCase().replace(/SECTION|SEC|\s/gi, '').trim();
      if (secLetter.includes('-')) {
        secLetter = secLetter.split('-').pop();
      }
      const combinedSection = `${yrNum}-${secLetter || 'A'}`;

      const enrollmentData = {
        ...formData,
        enrollment_type: formData.enrollmentType || 'Regular',
        enrollmentType: formData.enrollmentType || 'Regular',
        section: combinedSection,
        studentId: cleanStudentId || formData.studentId.trim(),
        contactNumber: cleanContact || formData.contactNumber.trim(),
        emergencyNumber: cleanEmer || formData.emergencyNumber.trim(),
        email: formData.email.trim(),
        lastName: cleanLastName,
        firstName: cleanFirstName,
        middleName: cleanMiddleName,
        suffix: cleanSuffix || null,
        street: cleanStreet,
        municipality: cleanMunicipality,
        province: cleanProvince,
        emergencyContact: cleanEmergencyContact,
        fullName: `${cleanLastName}, ${cleanFirstName} ${cleanMiddleName}${cleanSuffix ? ' ' + cleanSuffix : ''}`.replace(/\s+/g, ' ').trim(),
        birthDate: cleanBirthDate,
        status: 'Pending',
        registrationPhoto: registrationPhoto || null,
        reg_form: registrationPhoto || null,
        id_photo_2x2: idPhoto2x2 || null,
        photo: idPhoto2x2 || null,
        is_flagged_regform: Boolean(corUploadWarning),
        regform_flag_reason: corUploadWarning || null,
      };

      setSubmitStatusMessage('Submitting your enrollment... (This may take a moment on slower connections)');
      setSubmitErrorNotice('');

      // Auto-retry with backoff for unstable / weak mobile signals
      let submitSuccess = false;
      let lastSubmitError = null;
      const MAX_RETRIES = 3;

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          if (attempt > 1) {
            setSubmitStatusMessage(`Retrying submission (Attempt ${attempt} of ${MAX_RETRIES})... Please keep this browser window open.`);
            await new Promise(r => setTimeout(r, attempt * 1200));
          }

          await submitEnrollment(enrollmentData);
          submitSuccess = true;
          break;
        } catch (subErr) {
          lastSubmitError = subErr;
          const msg = String(subErr?.message || '').toLowerCase();
          // If server rejects with validation / duplicate error, do not retry
          if (msg.includes('already exists') || msg.includes('duplicate') || msg.includes('required') || msg.includes('invalid') || msg.includes('short') || msg.includes('long')) {
            break;
          }
          console.warn(`Submission attempt ${attempt} failed on unstable network:`, subErr);
        }
      }

      if (!submitSuccess) {
        throw lastSubmitError;
      }

      showToast('Enrollment submitted successfully! Your application has been received.', 'success');
      setSubmitted(true);
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      localStorage.removeItem('enrollmentFormData');

    } catch (error) {
      console.error('❌ Enrollment submission failed:', error);
      const raw = error?.message || '';
      const isNet = raw.toLowerCase().includes('fetch') || raw.toLowerCase().includes('network') || raw.toLowerCase().includes('timeout') || !navigator.onLine;
      const cField = error?.conflictField;
      const isEmailConflict = cField === 'email' || (raw.toLowerCase().includes('email') && !raw.toLowerCase().includes('student'));
      const isSidConflict = cField === 'studentId' || (raw.toLowerCase().includes('student') && !raw.toLowerCase().includes('email'));

      let friendly = raw;
      if (raw.includes('Bawal mag-enroll') || raw.includes('Hindi na maaaring')) {
        friendly = raw;
      } else if (raw.toLowerCase().includes('already exists') || raw.toLowerCase().includes('duplicate')) {
        if (isEmailConflict) {
          friendly = `Email "${formData.email}" is already registered in the system. Please use a different email address.`;
        } else if (isSidConflict) {
          friendly = `Student ID "${formData.studentId}" is already registered in the system. Please verify your Student ID.`;
        } else {
          friendly = `Student ID "${formData.studentId}" or Email "${formData.email}" is already registered in the system.`;
        }
      } else if (isNet) {
        friendly = 'Internet connection was interrupted during submission. Your form entries remain securely saved. Please click "Retry Submission" below.';
      } else if (raw) {
        friendly = `Submission Notice: ${raw}`;
      } else {
        friendly = 'Unable to submit due to unstable network connectivity. Your saved data is preserved. Please click Submit again once connection stabilizes.';
      }
      showToast(friendly, 'error');
      setSubmitErrorNotice(friendly);
    } finally {
      setIsSubmitting(false);
      setSubmitStatusMessage('');
    }
  };

  if (!enrollmentStatus.isOpen) {
    return (
      <div className="min-h-screen min-h-[100dvh] app-min-screen-height bg-gradient-to-b from-green-50/50 via-white to-gray-50 text-gray-900 font-sans flex flex-col justify-between w-full">
        <header className="sticky top-0 z-40 bg-emerald-900/95 backdrop-blur-md text-white shadow-md border-b border-emerald-800/80 w-full shrink-0">
          <div className="w-full px-4 sm:px-8 lg:px-12 py-2.5 sm:py-3.5 flex justify-between items-center gap-2">
            <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center shrink-0">
                <img src={`${import.meta.env.BASE_URL}cvsu.png`} alt="CvSU Logo" className="w-full h-full object-contain drop-shadow-md" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-[11px] xs:text-xs sm:text-lg font-black tracking-tight truncate">Cavite State University Naic</h1>
                <p className="text-emerald-200 text-[8px] xs:text-[9px] sm:text-xs font-medium leading-tight">National Service Training Program Student Enrollment</p>
              </div>
            </div>
            <Link
              to="/"
              className="flex items-center gap-1 bg-emerald-800/90 hover:bg-emerald-700 text-emerald-100 font-bold px-2.5 sm:px-4 py-1.5 rounded-xl text-[10px] sm:text-xs border border-emerald-700/80 active:scale-95 transition-all shadow-sm shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
              <span>Back to Home</span>
            </Link>
          </div>
        </header>

        <main className="max-w-xl mx-auto py-10 sm:py-16 px-4 w-full text-center flex-1 flex flex-col items-center justify-center my-auto">
          <div className="bg-white rounded-3xl p-6 sm:p-10 shadow-2xl border border-gray-200/80 space-y-4 w-full">
            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center mx-auto shadow-inner border border-amber-200">
              <Clock className="w-8 h-8 sm:w-10 sm:h-10 text-amber-600" />
            </div>

            <h2 className="text-xl sm:text-2xl font-black text-emerald-950">{enrollmentStatus.headline}</h2>
            <p className="text-gray-600 text-xs sm:text-sm leading-relaxed font-medium">
              {enrollmentStatus.subtext}
            </p>

            {enrollmentStatus.openAtFormatted && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-center my-3">
                <p className="text-xs text-emerald-800 font-bold uppercase tracking-wider mb-1 flex items-center justify-center gap-1.5">
                  <Calendar className="w-4 h-4 text-emerald-700" /> Scheduled Opening Date &amp; Time
                </p>
                <p className="text-base sm:text-lg font-black text-emerald-950">{enrollmentStatus.openAtFormatted}</p>
                {enrollmentStatus.closeAtFormatted && (
                  <p className="text-xs text-emerald-700 font-medium mt-1">Application Deadline: <strong>{enrollmentStatus.closeAtFormatted}</strong></p>
                )}
              </div>
            )}

            {enrollmentStatus.customNotice && (
              <div className="text-emerald-900 text-xs sm:text-sm font-medium bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-start gap-2.5 text-left">
                <AlertCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{enrollmentStatus.customNotice}</span>
              </div>
            )}

            <div className="pt-2">
              <Link
                to="/"
                className="inline-flex items-center gap-2 bg-emerald-800 hover:bg-emerald-700 text-white font-black px-6 py-3 rounded-2xl text-xs sm:text-sm shadow-md transition-all active:scale-95"
              >
                &larr; Return to Main Portal
              </Link>
            </div>
          </div>
        </main>

        <footer className="bg-emerald-950 text-white py-4 px-4 text-center text-xs shrink-0 w-full mt-auto border-t border-emerald-900/60">
          <p className="font-medium text-emerald-300">© {new Date().getFullYear()} Cavite State University - Naic Campus • NSTP System</p>
          <p className="text-[10.5px] text-emerald-400/70 mt-0.5">National Service Training Program • All Rights Reserved</p>
        </footer>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen min-h-[100dvh] app-min-screen-height bg-gradient-to-br from-emerald-900 via-emerald-950 to-teal-950 flex items-center justify-center p-4">
        <div className="bg-white/95 backdrop-blur-md rounded-3xl shadow-2xl p-8 sm:p-10 max-w-md w-full text-center border border-emerald-500/20">
          <div className="w-20 h-20 bg-emerald-100 rounded-3xl flex items-center justify-center mx-auto mb-5 border-4 border-emerald-500/30 shadow-inner">
            <CheckCircle className="w-10 h-10 text-emerald-600" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-emerald-950 mb-2">Enrollment Submitted!</h2>
          <p className="text-gray-600 text-xs sm:text-sm mb-6 font-medium leading-relaxed">
            Your NSTP enrollment application has been successfully submitted to Cavite State University Naic. You will receive an official update once reviewed.
          </p>
          <Link
            to="/"
            className="inline-block w-full bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black px-6 py-3.5 rounded-xl transition-all shadow-md active:scale-95 text-sm"
          >
            Return to Homepage →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-gradient-to-b from-green-50/50 via-white to-gray-50 text-gray-900 font-sans selection:bg-emerald-500 selection:text-white flex flex-col justify-between">

      {/* Sticky Glassmorphic Header - Scaled Miniature Match */}
      <header className="sticky top-0 z-40 bg-emerald-900/95 backdrop-blur-md text-white shadow-md border-b border-emerald-800/80 w-full">
        <div className="w-full px-4 sm:px-8 lg:px-12 py-2.5 sm:py-3.5 flex justify-between items-center gap-2">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center shrink-0">
              <img src={`${import.meta.env.BASE_URL}cvsu.png`} alt="CvSU Logo" className="w-full h-full object-contain drop-shadow-md" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-[11px] xs:text-xs sm:text-lg font-black tracking-tight truncate">Cavite State University Naic</h1>
              <p className="text-emerald-200 text-[8px] xs:text-[9px] sm:text-xs font-medium leading-tight">National Service Training Program Student Enrollment</p>
            </div>
          </div>

          <Link
            to="/"
            className="flex items-center gap-1 bg-emerald-800/90 hover:bg-emerald-700 text-emerald-100 font-bold px-2.5 sm:px-4 py-1.5 rounded-xl text-[10px] sm:text-xs border border-emerald-700/80 active:scale-95 transition-all shadow-sm shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Main Form Container - Compact Mobile Spacing */}
      <main className="max-w-5xl mx-auto py-4 sm:py-10 px-3 sm:px-4 w-full flex-1">
        <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xl border border-emerald-100/80 overflow-hidden">

          {/* Hero Header Banner */}
          <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-4 sm:p-8 text-center relative overflow-hidden">
            <div className="absolute top-0 right-0 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none"></div>
            <span className="inline-flex items-center gap-1.5 bg-amber-400 text-gray-950 font-black text-[10px] sm:text-[11px] uppercase tracking-wider px-3 py-0.5 rounded-full mb-2 shadow-sm">
              Official Student Enrollment Form
            </span>
            <h2 className="text-lg sm:text-3xl font-black text-white tracking-tight">
              NSTP Enrollment Application
            </h2>
            <p className="text-emerald-200 text-[11px] sm:text-sm mt-1.5 max-w-xl mx-auto font-medium">
              Cavite State University Naic Campus • Please provide accurate details matching your official CvSU Registration Form.
            </p>
          </div>

          <div className="p-4 sm:p-8 space-y-5 sm:space-y-8">
            {/* Real-time Network Status Indicator */}
            {!isOnline && (
              <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-red-900">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                  <div>
                    <p className="font-black text-red-950">⚠️ Offline Mode: No Internet Connection</p>
                    <p className="text-[11px] sm:text-xs text-red-800 font-medium">Do not worry—all your form inputs are automatically saved on your device so no progress is lost.</p>
                  </div>
                </div>
              </div>
            )}

            {/* Saved Progress / Draft Restoration Banner */}
            {draftPromptVisible && (
              <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm animate-fade-in">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600/10 flex items-center justify-center text-emerald-800 shrink-0 mt-0.5 sm:mt-0">
                    <CheckCircle className="w-5 h-5 text-emerald-700" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-emerald-950">
                      Saved Draft Found
                    </h4>
                    <p className="text-[11px] sm:text-xs text-emerald-800 font-medium leading-relaxed">
                      We found previously saved application progress from your last session. Would you like to continue?
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-end pt-1 sm:pt-0">
                  <button
                    type="button"
                    onClick={handleStartFresh}
                    className="flex-1 sm:flex-none text-xs font-extrabold text-gray-700 hover:text-red-700 bg-white hover:bg-red-50 border border-gray-300 hover:border-red-300 px-3.5 py-2 rounded-xl transition-all cursor-pointer active:scale-95 text-center"
                  >
                    Start Fresh
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDraft}
                    className="flex-1 sm:flex-none text-xs font-black text-emerald-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 px-4 py-2 rounded-xl transition-all shadow-xs cursor-pointer active:scale-95 text-center"
                  >
                    Resume Draft ✓
                  </button>
                </div>
              </div>
            )}

            {/* Submission Error & Instant Retry Notice */}
            {submitErrorNotice && (
              <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 shadow-sm animate-shake">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <h4 className="text-xs sm:text-sm font-black text-red-950">Submission Notice</h4>
                    <p className="text-xs text-red-800 font-medium mt-0.5 leading-relaxed">{submitErrorNotice}</p>
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={isSubmitting}
                      className="mt-3 px-4 py-2 bg-emerald-800 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Submission</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {errorBanner.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-5 animate-shake shadow-sm">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-red-900 font-extrabold text-sm mb-1.5">Please correct the following fields before submitting:</p>
                    <ul className="space-y-1">
                      {errorBanner.map((msg, i) => (
                        <li key={i} className="text-red-700 text-xs font-semibold flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0"></span>
                          {msg}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setErrorBanner([]); if (errorTimerRef.current) clearTimeout(errorTimerRef.current); }}
                    className="text-red-400 hover:text-red-700 flex-shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} onKeyDown={(e) => e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.preventDefault()} autoComplete="off" spellCheck="false" data-lpignore="true" className="space-y-6 sm:space-y-8">
              {/* Step 1: Personal Information */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-emerald-950">1. Personal &amp; Demographic Information</h3>
                    <p className="text-xs text-gray-500 font-medium">Enter your full legal name, student number, birthdate, personal statistics, and complete address</p>
                  </div>
                </div>

                {/* Name fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
                  <div>
                    <label htmlFor="lastName" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Last Name *</label>
                    <input
                      ref={el => fieldRefs.current.lastName = el}
                      type="text"
                      name="lastName"
                      id="lastName"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Dela Cruz"
                      value={formData.lastName}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.lastName ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.lastName && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.lastName}</p>}
                  </div>

                  <div>
                    <label htmlFor="firstName" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">First Name *</label>
                    <input
                      ref={el => fieldRefs.current.firstName = el}
                      type="text"
                      name="firstName"
                      id="firstName"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Juan"
                      value={formData.firstName}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.firstName ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.firstName && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.firstName}</p>}
                  </div>

                  <div>
                    <label htmlFor="middleName" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Middle Name</label>
                    <input
                      type="text"
                      name="middleName"
                      id="middleName"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Santos (Optional)"
                      value={formData.middleName}
                      onChange={handleChange}
                      className="w-full px-4 py-2.5 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium"
                    />
                  </div>

                  <div>
                    <label htmlFor="suffix" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Suffix</label>
                    <div className="relative">
                      <select
                        id="suffix"
                        name="suffix"
                        value={formData.suffix || ''}
                        onChange={handleChange}
                        className="w-full px-4 py-2.5 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium cursor-pointer relative z-10 pointer-events-auto"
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
                </div>

                {/* Student ID and Email */}
                <div className="grid md:grid-cols-2 gap-4 mt-4">
                  <div>
                    <label htmlFor="studentId" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Student No. (9 digits) *</label>
                    <input
                      ref={el => fieldRefs.current.studentId = el}
                      type="text"
                      name="studentId"
                      id="studentId"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="202400001"
                      value={formData.studentId}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.studentId ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.studentId && (!eligibilityNotice || (eligibilityField !== 'studentId' && eligibilityField !== 'both')) && (
                      <p className="text-red-500 text-[11px] font-bold mt-1">{errors.studentId}</p>
                    )}
                    {isCheckingEligibility && (
                      <p className="text-[11px] text-gray-500 font-medium mt-1 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full border border-emerald-600 border-t-transparent animate-spin"></span>
                        Checking student enrollment history...
                      </p>
                    )}
                    {eligibilityNotice && (eligibilityField === 'studentId' || eligibilityField === 'both' || !eligibilityField) && (
                      <div className="mt-2 p-2.5 bg-red-50 border border-red-300 rounded-xl text-red-900 text-xs font-bold flex items-start gap-2 shadow-2xs animate-fade-in">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-black text-red-950 text-[11px] uppercase tracking-wide">Bawal Mag-enroll (Already Enrolled)</p>
                          <p className="font-medium text-[11px] text-red-800 mt-0.5 leading-snug">{eligibilityNotice}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="email" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Email Address *</label>
                    <input
                      ref={el => fieldRefs.current.email = el}
                      type="email"
                      name="email"
                      id="email"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="student@gmail.com or student@cvsu.edu.ph"
                      value={formData.email}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.email ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.email && (!eligibilityNotice || (eligibilityField !== 'email' && eligibilityField !== 'both')) && (
                      <p className="text-red-500 text-[11px] font-bold mt-1">{errors.email}</p>
                    )}
                    {eligibilityNotice && (eligibilityField === 'email' || eligibilityField === 'both') && (
                      <div className="mt-2 p-2.5 bg-red-50 border border-red-300 rounded-xl text-red-900 text-xs font-bold flex items-start gap-2 shadow-2xs animate-fade-in">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-black text-red-950 text-[11px] uppercase tracking-wide">Email Already Registered</p>
                          <p className="font-medium text-[11px] text-red-800 mt-0.5 leading-snug">{eligibilityNotice}</p>
                        </div>
                      </div>
                    )}
                    {errors.email && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.email}</p>}
                  </div>
                </div>

                {/* Birthdate and Age */}
                <div className="mt-4">
                  <label htmlFor="birthDate" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Birthdate *</label>
                  <input
                    ref={el => fieldRefs.current.birthMonth = el}
                    type="date"
                    name="birthDate"
                    id="birthDate"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck="false"
                    data-lpignore="true"
                    max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                    value={
                      formData.birthYear && formData.birthMonth && formData.birthDay
                        ? `${formData.birthYear}-${String(formData.birthMonth).padStart(2, '0')}-${String(formData.birthDay).padStart(2, '0')}`
                        : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        const upd = { ...formData, birthYear: '', birthMonth: '', birthDay: '', age: '' };
                        setFormData(upd);
                        return;
                      }
                      const [y, m, d] = val.split('-');
                      const currentYr = new Date().getFullYear();
                      let safeY = y;
                      if (parseInt(safeY) > currentYr) {
                        safeY = currentYr.toString();
                      }

                      const birth = new Date(parseInt(safeY), parseInt(m) - 1, parseInt(d));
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

                      const upd = {
                        ...formData,
                        birthYear: safeY,
                        birthMonth: String(parseInt(m)),
                        birthDay: String(parseInt(d)),
                        age: calcAge
                      };
                      setFormData(upd);
                      if (errors.birthMonth || errors.birthDay || errors.birthYear || errors.age) {
                        setErrors(prev => ({ ...prev, birthMonth: '', birthDay: '', birthYear: '', age: '' }));
                      }
                    }}
                    className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.birthMonth || errors.birthDay || errors.birthYear ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                  />
                  {(errors.birthMonth || errors.birthDay || errors.birthYear) && (
                    <p className="text-red-500 text-[11px] font-bold mt-1">{errors.birthMonth || errors.birthDay || errors.birthYear}</p>
                  )}
                </div>

                {/* Age, Civil Status, Sex, Registered Voter */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
                  <div>
                    <label htmlFor="age" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 whitespace-nowrap">Age *</label>
                    <input
                      ref={el => fieldRefs.current.age = el}
                      type="text"
                      name="age"
                      id="age"
                      readOnly
                      placeholder="Auto-computed"
                      value={formData.age || ''}
                      className="w-full px-4 py-2.5 text-xs sm:text-sm bg-gray-100 border border-gray-200 rounded-xl outline-none font-bold text-emerald-950 cursor-not-allowed"
                    />
                    {errors.age && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.age}</p>}
                  </div>

                  <div>
                    <label htmlFor="civilStatus" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Civil Status *</label>
                    <select
                      ref={el => fieldRefs.current.civilStatus = el}
                      name="civilStatus"
                      id="civilStatus"
                      required
                      value={formData.civilStatus}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.civilStatus ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Status</option>
                      <option value="Single">Single</option>
                      <option value="Married">Married</option>
                      <option value="Divorced">Divorced</option>
                      <option value="Widowed">Widowed</option>
                    </select>
                    {errors.civilStatus && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.civilStatus}</p>}
                  </div>

                  <div>
                    <label htmlFor="sex" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Sex *</label>
                    <select
                      ref={el => fieldRefs.current.sex = el}
                      name="sex"
                      id="sex"
                      required
                      value={formData.sex}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.sex ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Sex</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                    </select>
                    {errors.sex && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.sex}</p>}
                  </div>

                  <div>
                    <label htmlFor="registeredVoter" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Registered Voter? *</label>
                    <select
                      ref={el => fieldRefs.current.registeredVoter = el}
                      name="registeredVoter"
                      id="registeredVoter"
                      required
                      value={formData.registeredVoter || ''}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.registeredVoter ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Option</option>
                      <option value="Yes">Yes (Registered Voter)</option>
                      <option value="No">No (Not Registered)</option>
                    </select>
                    {errors.registeredVoter && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.registeredVoter}</p>}
                  </div>
                </div>

                {/* Contact Number & Facebook */}
                <div className="grid md:grid-cols-2 gap-4 mt-4">
                  <div>
                    <label htmlFor="contactNumber" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Contact No. (11 digits) *</label>
                    <input
                      ref={el => fieldRefs.current.contactNumber = el}
                      type="text"
                      name="contactNumber"
                      id="contactNumber"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="09123456789"
                      value={formData.contactNumber || '09'}
                      onChange={(e) => {
                        let val = e.target.value.replace(/\D/g, '');
                        if (!val || val === '0') {
                          val = '09';
                        } else if (!val.startsWith('09')) {
                          if (val.startsWith('9')) {
                            val = '0' + val;
                          } else {
                            val = '09' + val;
                          }
                        }
                        val = val.slice(0, 11);
                        const upd = { ...formData, contactNumber: val };
                        setFormData(upd);
                        if (errors.contactNumber) setErrors(prev => ({ ...prev, contactNumber: '' }));
                      }}
                      onFocus={(e) => {
                        if (!e.target.value) {
                          const upd = { ...formData, contactNumber: '09' };
                          setFormData(upd);
                        }
                      }}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.contactNumber ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.contactNumber && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.contactNumber}</p>}
                  </div>

                  <div>
                    <label htmlFor="facebookAccount" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Facebook Account / Profile Link *</label>
                    <input
                      ref={el => fieldRefs.current.facebookAccount = el}
                      type="text"
                      name="facebookAccount"
                      id="facebookAccount"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="https://facebook.com/username"
                      value={formData.facebookAccount || ''}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.facebookAccount ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.facebookAccount && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.facebookAccount}</p>}
                  </div>
                </div>

                {/* Height, Weight, Blood Type */}
                <div className="grid md:grid-cols-3 gap-4 mt-4">
                  <div>
                    <label htmlFor="heightInput" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                      <span>Height *</span>
                      {formData.height && <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">System: {formData.height} cm</span>}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        ref={el => fieldRefs.current.height = el}
                        type="text"
                        name="height"
                        id="heightInput"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck="false"
                        data-lpignore="true"
                        placeholder={heightUnit === 'cm' ? 'e.g. 165' : heightUnit === 'ft' ? "e.g. 5'8\" or 5.7" : 'e.g. 1.65'}
                        value={heightInput}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9.'"]/g, '');
                          setHeightInput(raw);
                          const cmVal = convertToCm(raw, heightUnit);
                          const updated = { ...formData, height: cmVal };
                          setFormData(updated);
                        }}
                        className={`flex-1 min-w-0 px-3.5 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.height ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                      />
                      <select
                        id="heightUnit"
                        name="heightUnit"
                        value={heightUnit}
                        onChange={(e) => {
                          const newUnit = e.target.value;
                          setHeightUnit(newUnit);
                          const cmVal = convertToCm(heightInput, newUnit);
                          const updated = { ...formData, height: cmVal };
                          setFormData(updated);
                        }}
                        className="px-2.5 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                      >
                        <option value="cm">cm</option>
                        <option value="ft">ft / in</option>
                        <option value="m">m</option>
                      </select>
                    </div>
                    {errors.height && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.height}</p>}
                  </div>

                  <div>
                    <label htmlFor="weightInput" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                      <span>Weight *</span>
                      {formData.weight && <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">System: {formData.weight} kg</span>}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        ref={el => fieldRefs.current.weight = el}
                        type="text"
                        name="weight"
                        id="weightInput"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck="false"
                        data-lpignore="true"
                        placeholder={weightUnit === 'kg' ? 'e.g. 55' : 'e.g. 120'}
                        value={weightInput}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9.]/g, '');
                          setWeightInput(raw);
                          const kgVal = convertToKg(raw, weightUnit);
                          const updated = { ...formData, weight: kgVal };
                          setFormData(updated);
                        }}
                        className={`flex-1 min-w-0 px-3.5 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.weight ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                      />
                      <select
                        id="weightUnit"
                        name="weightUnit"
                        value={weightUnit}
                        onChange={(e) => {
                          const newUnit = e.target.value;
                          setWeightUnit(newUnit);
                          const kgVal = convertToKg(weightInput, newUnit);
                          const updated = { ...formData, weight: kgVal };
                          setFormData(updated);
                        }}
                        className="px-2.5 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none cursor-pointer hover:bg-gray-200"
                      >
                        <option value="kg">kg</option>
                        <option value="lbs">lbs</option>
                      </select>
                    </div>
                    {errors.weight && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.weight}</p>}
                  </div>

                  <div>
                    <label htmlFor="bloodType" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Blood Type *</label>
                    <select
                      ref={el => fieldRefs.current.bloodType = el}
                      name="bloodType"
                      id="bloodType"
                      required
                      value={formData.bloodType}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.bloodType ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Blood Type</option>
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
                    {errors.bloodType && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.bloodType}</p>}
                  </div>
                </div>

                {/* Complete Address */}
                <div className="grid md:grid-cols-3 gap-4 mt-4">
                  <div>
                    <label htmlFor="street" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Street / Barangay *</label>
                    <input
                      ref={el => fieldRefs.current.street = el}
                      type="text"
                      name="street"
                      id="street"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Blk 1 Lot 2, Mahogany St., Brgy. Bucana"
                      value={formData.street}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.street ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.street && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.street}</p>}
                  </div>

                  <div>
                    <label htmlFor="municipality" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Municipality / City *</label>
                    <input
                      ref={el => fieldRefs.current.municipality = el}
                      type="text"
                      name="municipality"
                      id="municipality"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Naic"
                      value={formData.municipality}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.municipality ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.municipality && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.municipality}</p>}
                  </div>

                  <div>
                    <label htmlFor="province" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Province *</label>
                    <input
                      ref={el => fieldRefs.current.province = el}
                      type="text"
                      name="province"
                      id="province"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Cavite"
                      value={formData.province}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.province ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.province && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.province}</p>}
                  </div>
                </div>
              </div>

              {/* Step 2: Academic Information */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-emerald-950">2. Academic Information</h3>
                    <p className="text-xs text-gray-500 font-medium">Select your degree program, section, and year level</p>
                  </div>
                </div>

                {/* Enrollment Classification */}
                <div className="mb-4 p-3.5 bg-emerald-50/70 rounded-2xl border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-emerald-950 mb-0.5">
                      Enrollment Classification / Type *
                    </label>
                    <p className="text-[11px] text-emerald-800/90 font-medium">
                      Select whether you are a Regular Enrollee or a Cross-Enrollee (from another department/campus).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, enrollmentType: 'Regular' }))}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                        (formData.enrollmentType || 'Regular') === 'Regular'
                          ? 'bg-emerald-700 text-white shadow-sm ring-2 ring-emerald-600/30'
                          : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <CheckCircle className={`w-3.5 h-3.5 ${(formData.enrollmentType || 'Regular') === 'Regular' ? 'text-white' : 'text-transparent'}`} />
                      Regular Enrollment
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, enrollmentType: 'Cross Enrollment' }))}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                        formData.enrollmentType === 'Cross Enrollment'
                          ? 'bg-amber-600 text-white shadow-sm ring-2 ring-amber-500/30'
                          : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <CheckCircle className={`w-3.5 h-3.5 ${formData.enrollmentType === 'Cross Enrollment' ? 'text-white' : 'text-transparent'}`} />
                      Cross Enrollment
                    </button>
                  </div>
                </div>

                <div className="grid md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="program" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Program *</label>
                    <select
                      ref={el => fieldRefs.current.program = el}
                      name="program"
                      id="program"
                      required
                      value={formData.program}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.program ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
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
                    {errors.program && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.program}</p>}
                  </div>

                  <div>
                    <label htmlFor="section" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Section *</label>
                    <select
                      ref={el => fieldRefs.current.section = el}
                      name="section"
                      id="section"
                      required
                      value={formData.section}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.section ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Section</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                      <option value="D">D</option>
                    </select>
                    {errors.section && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.section}</p>}
                  </div>

                  <div>
                    <label htmlFor="yearLevel" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Year Level *</label>
                    <select
                      ref={el => fieldRefs.current.yearLevel = el}
                      name="yearLevel"
                      id="yearLevel"
                      required
                      value={formData.yearLevel}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.yearLevel ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    >
                      <option value="">Select Year</option>
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </select>
                    {errors.yearLevel && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.yearLevel}</p>}
                  </div>
                </div>
              </div>

              {/* Step 3: Select NSTP Component */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <Award className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-emerald-950">3. Select NSTP Component *</h3>
                    <p className="text-xs text-gray-500 font-medium">Choose your preferred National Service Training Program component (CWTS, LTS, or ROTC)</p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  {[
                    {
                      id: 'CWTS',
                      title: 'CWTS',
                      subtitle: 'Civic Welfare Training Service',
                      desc: 'Community development, environmental health, and civic welfare initiatives.',
                      badge: 'Civic & Community'
                    },
                    {
                      id: 'LTS',
                      title: 'LTS',
                      subtitle: 'Literacy Training Service',
                      desc: 'Teaching literacy and math skills to children and out-of-school youth.',
                      badge: 'Education & Literacy'
                    },
                    {
                      id: 'ROTC',
                      title: 'ROTC',
                      subtitle: "Reserve Officers' Training Corps",
                      desc: 'Military defense training, leadership development, and physical discipline.',
                      badge: 'Military & Defense'
                    }
                  ].map(item => (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (formData.nstpComponent !== item.id) {
                          setPendingTrack(item);
                        }
                      }}
                      className={`cursor-pointer rounded-2xl p-5 border-2 transition-all relative flex flex-col justify-between ${formData.nstpComponent === item.id
                        ? 'bg-emerald-50/90 border-emerald-600 shadow-md ring-2 ring-emerald-500/20'
                        : 'bg-white border-gray-200 hover:border-emerald-300 hover:shadow-sm'
                        }`}
                    >
                      <div>
                        <div className="flex justify-between items-start mb-2.5">
                          <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full ${formData.nstpComponent === item.id ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-700'
                            }`}>
                            {item.badge}
                          </span>
                          <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${formData.nstpComponent === item.id ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-gray-300'
                            }`}>
                            {formData.nstpComponent === item.id && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </div>
                        <h4 className="text-xl font-black text-emerald-950">{item.title}</h4>
                        <p className="text-xs font-extrabold text-emerald-800 mb-2">{item.subtitle}</p>
                        <p className="text-[11px] text-gray-600 leading-relaxed font-medium">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 4: Emergency Contact Information (Kept strictly to Emergency Contact Person & Number) */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <Heart className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-emerald-950">4. Emergency Contact Info</h3>
                    <p className="text-xs text-gray-500 font-medium">Provide emergency contact details for student safety and emergency response</p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="emergencyContact" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact Person *</label>
                    <input
                      ref={el => fieldRefs.current.emergencyContact = el}
                      type="text"
                      name="emergencyContact"
                      id="emergencyContact"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="Parent or Guardian Name"
                      value={formData.emergencyContact}
                      onChange={handleChange}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.emergencyContact ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.emergencyContact && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.emergencyContact}</p>}
                  </div>

                  <div>
                    <label htmlFor="emergencyNumber" className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Emergency Contact No. *</label>
                    <input
                      ref={el => fieldRefs.current.emergencyNumber = el}
                      type="tel"
                      name="emergencyNumber"
                      id="emergencyNumber"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck="false"
                      data-lpignore="true"
                      placeholder="09123456789"
                      value={formData.emergencyNumber || '09'}
                      onChange={(e) => {
                        let val = e.target.value.replace(/\D/g, '');
                        if (!val || val === '0') {
                          val = '09';
                        } else if (!val.startsWith('09')) {
                          if (val.startsWith('9')) {
                            val = '0' + val;
                          } else {
                            val = '09' + val;
                          }
                        }
                        val = val.slice(0, 11);
                        const upd = { ...formData, emergencyNumber: val };
                        setFormData(upd);
                        if (errors.emergencyNumber) setErrors(prev => ({ ...prev, emergencyNumber: '' }));
                      }}
                      onFocus={(e) => {
                        if (!e.target.value) {
                          const upd = { ...formData, emergencyNumber: '09' };
                          setFormData(upd);
                        }
                      }}
                      className={`w-full px-4 py-2.5 text-xs sm:text-sm bg-white border rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none transition-all font-medium ${errors.emergencyNumber ? 'border-red-500 bg-red-50/50' : 'border-gray-200'}`}
                    />
                    {errors.emergencyNumber && <p className="text-red-500 text-[11px] font-bold mt-1">{errors.emergencyNumber}</p>}
                  </div>
                </div>
              </div>

              {/* Step 5: Certificate of Registration */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-4 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <FileCheck className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <h3 className="text-base font-black text-emerald-950">5. Certificate of Registration (COR / Registration Form) *</h3>
                    </div>
                    <p className="text-xs text-gray-500 font-medium mt-1">Attach an official digital copy or photo of your CvSU Registration Form (COR) to verify your enrolled subjects and enrollment validity.</p>
                  </div>
                </div>

                {corUploadWarning && (
                  <div className="mb-4 p-3.5 bg-amber-50 border-2 border-amber-300 rounded-2xl flex items-start gap-2.5 shadow-2xs animate-fade-in">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-amber-900 leading-snug">{corUploadWarning}</p>
                      <button
                        type="button"
                        onClick={() => setShowSampleCorModal(true)}
                        className="text-[11px] text-emerald-800 font-extrabold underline mt-1 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>View valid RegForm sample</span> &rarr;
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={photoInputRef}
                  type="file"
                  id="regform-file-input"
                  name="regformFileInput"
                  accept="image/*,.heic,.heif,application/pdf,.pdf"
                  onChange={handlePhotoChange}
                  className="hidden"
                />

                <input
                  ref={cameraInputRef}
                  type="file"
                  id="regform-camera-input"
                  name="regformCameraInput"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoChange}
                  className="hidden"
                />

                {!registrationPhoto ? (
                  <div
                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingCor(true); }}
                    onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingCor(false); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingCor(false);
                      const file = e.dataTransfer?.files?.[0];
                      if (file) handlePhotoChange(file);
                    }}
                    className={`border-2 border-dashed rounded-3xl p-8 text-center transition-all bg-white ${
                      isDraggingCor
                        ? 'border-emerald-600 bg-emerald-50 ring-4 ring-emerald-500/20 scale-[1.01]'
                        : errors.registrationPhoto ? 'border-red-400 bg-red-50/40' : 'border-emerald-200 hover:border-emerald-500 hover:shadow-sm'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-3 border border-emerald-100">
                      <Upload className={`w-7 h-7 transition-transform ${isDraggingCor ? 'scale-125 animate-bounce text-emerald-600' : ''}`} />
                    </div>
                    <h4 className="text-sm font-black text-emerald-950 mb-1">
                      {isDraggingCor ? 'Drop Registration Form (COR) Here' : 'Upload Registration Form (COR)'}
                    </h4>
                    <p className="text-xs text-gray-500 mb-5 max-w-sm mx-auto">
                      Drag &amp; drop file here or click buttons below. Supports PDF, PNG, JPG, or HEIC files.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3 justify-center">
                      <button
                        type="button"
                        onClick={() => triggerCorAction('file')}
                        className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        Choose RegForm File
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerCorAction('camera')}
                        className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-gray-800 hover:bg-gray-900 text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-amber-400" />
                        Scan / Take RegForm Photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white border-2 border-emerald-500 rounded-3xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
                    <div
                      onClick={() => setPreviewPhotoModal({
                        type: 'regform',
                        title: 'Certificate of Registration (COR)',
                        src: registrationPhoto
                      })}
                      className="flex items-center gap-4 min-w-0 cursor-pointer group hover:opacity-95"
                      title="Click to expand / inspect full Registration Form"
                    >
                      <div className="w-16 h-20 bg-gray-100 rounded-xl overflow-hidden border-2 border-emerald-300 shrink-0 shadow-sm flex items-center justify-center relative bg-white">
                        <img src={registrationPhoto} alt="Registration Form" className="w-full h-full object-contain p-0.5 group-hover:scale-105 transition-transform" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="w-5 h-5 drop-shadow" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full mb-1">
                          <CheckCircle className="w-3 h-3 text-emerald-600" /> COR Attached (Click to View)
                        </span>
                        <h4 className="text-xs font-black text-gray-900 truncate group-hover:text-emerald-700 transition-colors">Registration Form Uploaded</h4>
                        <p className="text-[11px] text-gray-500">Click photo to view full size, check clarity, or change</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                      <button
                        type="button"
                        onClick={() => setPreviewPhotoModal({
                          type: 'regform',
                          title: 'Certificate of Registration (COR)',
                          src: registrationPhoto
                        })}
                        className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-300" /> View Full
                      </button>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current.click()}
                        className="px-3.5 py-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegistrationPhoto(null)}
                        className="px-3.5 py-2 bg-red-100 hover:bg-red-200 text-red-700 text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                )}
                {errors.registrationPhoto && <p className="text-red-500 text-xs font-bold mt-2 text-center">{errors.registrationPhoto}</p>}
              </div>

              {/* Step 6: Official 2x2 ID Picture Attachment */}
              <div className="bg-gray-50/70 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 border border-gray-100/90 shadow-2xs">
                <div className="flex items-center gap-3 mb-4 pb-3 border-b border-gray-200/80">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-emerald-950">6. Official 2x2 ID Picture (White Background &amp; White Shirt) *</h3>
                    <p className="text-xs text-gray-500 font-medium">Attach your official 2x2 ID picture (Plain White Background, White Shirt / Collared). This photo will be printed directly on your official NSTP ID Card.</p>
                  </div>
                </div>

                <input
                  ref={idPhotoInputRef}
                  type="file"
                  id="idphoto-file-input"
                  name="idphotoFileInput"
                  accept="image/*,.heic,.heif"
                  onChange={handleIdPhotoChange}
                  className="hidden"
                />

                <input
                  ref={idCameraInputRef}
                  type="file"
                  id="idphoto-camera-input"
                  name="idphotoCameraInput"
                  accept="image/*"
                  capture="user"
                  onChange={handleIdPhotoChange}
                  className="hidden"
                />

                {!idPhoto2x2 ? (
                  <div
                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingIdPhoto(true); }}
                    onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingIdPhoto(false); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingIdPhoto(false);
                      const file = e.dataTransfer?.files?.[0];
                      if (file) handleIdPhotoChange(file);
                    }}
                    className={`border-2 border-dashed rounded-3xl p-8 text-center transition-all bg-white ${
                      isDraggingIdPhoto
                        ? 'border-emerald-600 bg-emerald-50 ring-4 ring-emerald-500/20 scale-[1.01]'
                        : errors.idPhoto2x2 ? 'border-red-400 bg-red-50/40' : 'border-emerald-200 hover:border-emerald-500 hover:shadow-sm'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-3 border border-emerald-100">
                      <Camera className={`w-7 h-7 transition-transform ${isDraggingIdPhoto ? 'scale-125 animate-bounce text-emerald-600' : ''}`} />
                    </div>
                    <h4 className="text-sm font-black text-emerald-950 mb-1">
                      {isDraggingIdPhoto ? 'Drop 2x2 ID Photo Here' : 'Upload 2x2 ID Photo'}
                    </h4>
                    <p className="text-xs text-gray-500 mb-4 max-w-sm mx-auto">
                      Drag &amp; drop photo here or choose options below. Formal 2x2 photo with a plain white background and a collared shirt.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3 justify-center">
                      <button
                        type="button"
                        onClick={() => trigger2x2Action('file')}
                        className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        Choose 2x2 Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => trigger2x2Action('camera')}
                        className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-emerald-800 to-teal-800 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-xs rounded-xl shadow-xs cursor-pointer active:scale-95 transition-all"
                      >
                        <Camera className="w-4 h-4 text-amber-300" />
                        <span>Take Photo with Camera</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white border-2 border-emerald-500 rounded-3xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
                    <div
                      onClick={() => setPreviewPhotoModal({
                        type: 'idphoto',
                        title: 'Official 2x2 ID Portrait Photo',
                        src: idPhoto2x2
                      })}
                      className="flex items-center gap-4 min-w-0 cursor-pointer group hover:opacity-95"
                      title="Click to expand / inspect full 2x2 ID Photo"
                    >
                      <div className="w-16 h-20 bg-gray-100 rounded-xl overflow-hidden border-2 border-emerald-300 shrink-0 shadow-sm flex items-center justify-center relative bg-white">
                        <img src={idPhoto2x2} alt="2x2 ID Photo" className="w-full h-full object-contain p-0.5 group-hover:scale-105 transition-transform" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="w-5 h-5 drop-shadow" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full mb-1">
                          <CheckCircle className="w-3 h-3 text-emerald-600" /> 2x2 ID Photo Ready (Click to View)
                        </span>
                        <h4 className="text-xs font-black text-gray-900 truncate group-hover:text-emerald-700 transition-colors">Official ID Photo Loaded</h4>
                        <p className="text-[11px] text-gray-500">Click photo to view full size portrait, check plain white background, or change</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                      <button
                        type="button"
                        onClick={() => setPreviewPhotoModal({
                          type: 'idphoto',
                          title: 'Official 2x2 ID Portrait Photo',
                          src: idPhoto2x2
                        })}
                        className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-300" /> View Full
                      </button>
                      <button
                        type="button"
                        onClick={() => idPhotoInputRef.current.click()}
                        className="px-3.5 py-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={() => setIdPhoto2x2(null)}
                        className="px-3.5 py-2 bg-red-100 hover:bg-red-200 text-red-700 text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                )}
                {errors.idPhoto2x2 && <p className="text-red-500 text-xs font-bold mt-2 text-center">{errors.idPhoto2x2}</p>}
              </div>

              {/* Live Camera Viewfinder Modal */}
              {showCameraModal && (
                <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4 animate-fade-in overflow-hidden touch-none select-none overscroll-none">
                  <div className="bg-emerald-950 rounded-2xl sm:rounded-3xl border border-emerald-800/80 shadow-2xl max-w-lg w-full max-h-[92dvh] overflow-hidden flex flex-col justify-between">
                    <div className="p-3.5 sm:p-4 bg-emerald-900 flex items-center justify-between text-white border-b border-emerald-800 shrink-0">
                      <div className="flex items-center gap-2">
                        <Camera className="w-5 h-5 text-amber-400" />
                        <h3 className="text-sm font-black">
                          {cameraTarget === 'idphoto' ? 'Take Official 2x2 ID Portrait' : 'Scan / Take Photo of Registration Form'}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={closeCameraModal}
                        className="w-8 h-8 rounded-full bg-emerald-800 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="relative bg-black flex-1 min-h-0 flex items-center justify-center overflow-hidden">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        autoPlay
                        className="w-full h-full max-h-[58dvh] object-cover enrollment-camera-video"
                        style={{
                          transform: 'none',
                          WebkitTransform: 'none'
                        }}
                      />
                    </div>

                    <div className="p-4 sm:p-5 bg-emerald-950 flex items-center justify-between gap-2 sm:gap-3">
                      <button
                        type="button"
                        onClick={toggleCameraFacing}
                        className="p-2.5 sm:p-3 bg-emerald-900 hover:bg-emerald-800 text-emerald-200 rounded-2xl transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-bold"
                        title="Switch Front / Back Camera"
                      >
                        <SwitchCamera className="w-4 h-4 text-amber-400" />
                        <span>{facingMode === 'user' ? 'Front Camera' : 'Back Camera'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={capturePhotoFromCamera}
                        className="flex-1 py-3 px-4 sm:px-6 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black rounded-2xl shadow-lg transition-all active:scale-95 text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer min-w-[140px]"
                      >
                        <Camera className="w-5 h-5" />
                        <span>Capture Photo</span>
                      </button>

                      <button
                        type="button"
                        onClick={closeCameraModal}
                        className="p-2.5 sm:p-3 bg-emerald-900 hover:bg-emerald-800 text-emerald-200 rounded-2xl transition-colors cursor-pointer text-xs font-bold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Privacy Notice Agreement & Acknowledgment Banner (Bottom Checkbox removed per request) */}
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${agreedToTerms ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-700'}`}>
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-emerald-950">
                      CvSU Naic Data Privacy Notice &amp; Terms of Consent
                    </h4>
                    <p className="text-[11px] sm:text-xs text-gray-600 font-medium">
                      {agreedToTerms
                        ? 'Consent confirmed in compliance with R.A. 10173 & R.A. 9163.'
                        : 'Review and consent required prior to enrollment submission.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className="px-4 py-2 text-xs font-bold text-emerald-800 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-all cursor-pointer shadow-2xs shrink-0 flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{agreedToTerms ? 'View Privacy Notice' : 'Review & Consent'}</span>
                </button>
              </div>

              {/* High-Impact Submit Button matching Landing/Login */}
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-4 px-8 rounded-2xl text-base sm:text-lg font-black transition-all shadow-xl active:scale-95 cursor-pointer flex items-center justify-center gap-2 ${isSubmitting
                  ? 'bg-amber-400/60 text-emerald-950/70 cursor-wait'
                  : 'bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 shadow-amber-950/20 hover:shadow-2xl hover:-translate-y-0.5'
                  }`}
              >
                {isSubmitting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-emerald-950/40 border-t-emerald-950 rounded-full animate-spin"></div>
                    <span className="text-xs sm:text-sm font-black">{submitStatusMessage || 'Processing Enrollment Submission...'}</span>
                  </>
                ) : (
                  <span>Submit NSTP Enrollment Application</span>
                )}
              </button>
            </form>
          </div>
        </div>
      </main>

      {/* Terms and Privacy Policy Modal - CvSU Naic Official Data Privacy Notice & Terms of Consent */}
      {showTermsModal && (
        <div
          className="fixed inset-0 bg-emerald-950/80 backdrop-blur-md flex items-center justify-center z-50 p-2.5 sm:p-5 animate-fade-in"
          onClick={() => {
            if (agreedToTerms) setShowTermsModal(false);
          }}
        >
          <div
            className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-3xl max-h-[94vh] max-h-[94dvh] flex flex-col border border-emerald-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-3.5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
              <div className="flex items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase tracking-widest font-black text-amber-300 bg-amber-400/15 px-2 py-0.5 rounded-full border border-amber-400/25">
                      Official University Notice
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white mt-0.5">
                    Data Privacy Notice and Terms of Consent
                  </h3>
                  <p className="text-emerald-200 text-xs font-medium">
                    Cavite State University - Naic • National Service Training Program (NSTP)
                  </p>
                </div>
              </div>
              {agreedToTerms && (
                <button
                  type="button"
                  onClick={() => setShowTermsModal(false)}
                  className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close Terms Modal"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Body Content - Exact CvSU Naic Official Notice */}
            <div className="p-5 sm:p-7 overflow-y-auto space-y-4 text-xs sm:text-sm text-gray-700 leading-relaxed max-h-[62vh]">
              {/* Introduction Card */}
              <div className="bg-emerald-50/80 border border-emerald-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs">
                <p className="text-emerald-950 font-semibold leading-relaxed text-justify">
                  <strong>Cavite State University - Naic (CvSU Naic)</strong> respects your right to privacy and is committed to protecting your personal data. In compliance with Republic Act No. 10173 (Data Privacy Act of 2012) and its Implementing Rules and Regulations (IRR), this Privacy Notice outlines how we collect, use, process, and protect your information when you enroll and use the National Service Training Program (NSTP) Record and Report Management System.
                </p>
              </div>

              {/* SECTION 1: PURPOSE OF DATA COLLECTION */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    1
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Purpose of Data Collection (Transparency &amp; Legitimate Purpose)
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 text-justify">
                  We collect and process personal information strictly for legitimate educational, administrative, and statutory purposes related to the NSTP, which include:
                </p>
                <ul className="space-y-1.5 text-gray-700 text-xs sm:text-sm font-medium">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Student registration and enrollment processing for CWTS, LTS, or ROTC components.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Academic record management, attendance tracking, grading, and report generation.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Compliance with reporting requirements mandated by the Commission on Higher Education (CHED), the National Service Training Program (NSTP) offices, and other authorized government agencies.</span>
                  </li>
                </ul>
              </div>

              {/* SECTION 2: LAWFUL BASIS FOR PROCESSING */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    2
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Lawful Basis for Processing
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 text-justify">
                  In accordance with the DPA IRR, your data is processed based on:
                </p>
                <ul className="space-y-2 text-gray-700 text-xs sm:text-sm font-medium">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify"><strong>Legal Obligation &amp; Public Authority:</strong> As a state university, CvSU Naic is mandated by Republic Act No. 9163 (NSTP Act of 2001) to implement the NSTP and submit student records and serial numbers to CHED and concerned agencies.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify"><strong>Legitimate Educational Interest:</strong> Processing is necessary to administer your training, monitor participation, evaluate performance, and issue completion certificates.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify"><strong>Consent:</strong> By checking the agreement and proceeding with your enrollment, you explicitly consent to the collection and processing of your personal data as described herein.</span>
                  </li>
                </ul>
              </div>

              {/* SECTION 3: PERSONAL & SENSITIVE INFORMATION COLLECTED AND STORED */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    3
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Personal &amp; Sensitive Information Collected and Stored
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 text-justify">
                  We collect only data necessary for your NSTP record:
                </p>
                <ul className="space-y-2 text-gray-700 text-xs sm:text-sm font-medium">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify"><strong>Personal Information:</strong> Full name, student ID number, degree program, year &amp; section, contact numbers, email address, home address, and emergency contact details.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify"><strong>Sensitive Personal Information:</strong> 2x2 formal ID photograph, Certificate of Registration (COR), and any disclosed health or physical condition declarations relevant to community field activities.</span>
                  </li>
                </ul>
              </div>

              {/* SECTION 4: DISCLOSURE & INSTITUTIONAL REPORTING */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    4
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Disclosure &amp; Institutional Reporting
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 text-justify">
                  Your information is treated with strict confidentiality and is shared only with authorized entities:
                </p>
                <ul className="space-y-1.5 text-gray-700 text-xs sm:text-sm font-medium">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">CHED Regional and Central Offices for official enrollment submission and National Serial Number issuance.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Department of National Defense (DND) / Armed Forces of the Philippines (AFP) exclusively for students enrolled under the ROTC component.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">CvSU Naic Campus Administration, Registrar, and NSTP Coordinators/Instructors for legitimate academic evaluation.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0 mt-2"></span>
                    <span className="text-justify font-bold text-amber-950">We do not sell, rent, or disclose your personal information to commercial third parties.</span>
                  </li>
                </ul>
              </div>

              {/* SECTION 5: SECURITY MEASURES */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    5
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Security Measures
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium leading-relaxed text-justify">
                  CvSU Naic implements reasonable and appropriate organizational, physical, and technical security measures to protect your personal data against unauthorized access, alteration, disclosure, or destruction. Access to student records is restricted strictly to authorized NSTP personnel with authenticated system credentials.
                </p>
              </div>

              {/* SECTION 6: YOUR RIGHTS AS A DATA SUBJECT & DPO INQUIRIES */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    6
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-emerald-950">
                    Your Rights as a Data Subject &amp; DPO Inquiries
                  </h4>
                </div>
                <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 text-justify">
                  Under the Data Privacy Act of 2012, you have the right to:
                </p>
                <ul className="space-y-1.5 text-gray-700 text-xs sm:text-sm font-medium mb-3">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Be informed about the processing of your personal data.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Access your personal data stored in the system.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">Object to or request rectification of inaccurate or outdated information.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 shrink-0 mt-2"></span>
                    <span className="text-justify">File a complaint before the National Privacy Commission (NPC) if your privacy rights have been violated.</span>
                  </li>
                </ul>
              </div>

              {/* SECTION 7: STUDENT DECLARATION AND CONSENT */}
              <div className="bg-amber-50/80 rounded-2xl p-4 sm:p-5 border border-amber-200/90 shadow-2xs">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-6 h-6 rounded-lg bg-amber-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-xs">
                    7
                  </div>
                  <h4 className="text-xs sm:text-sm md:text-base font-black text-amber-950">
                    Student Declaration and Consent
                  </h4>
                </div>
                <p className="text-amber-950 text-xs sm:text-sm font-semibold mb-2 text-justify">
                  By checking &apos;I Agree&apos; and submitting this enrollment application, I hereby declare that:
                </p>
                <ul className="space-y-1.5 text-gray-800 text-xs sm:text-sm font-medium">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0 mt-2"></span>
                    <span className="text-justify">I have read, understood, and voluntarily accept this Data Privacy Notice and Terms of Consent.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0 mt-2"></span>
                    <span className="text-justify">All information provided and documents uploaded (COR, 2x2 Photo) are true, correct, and legally authentic.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0 mt-2"></span>
                    <span className="text-justify">I authorize CvSU Naic to collect, process, store, and transmit my personal data for official NSTP academic and reporting requirements.</span>
                  </li>
                </ul>
              </div>

              {/* Interactive Agreement Checkbox inside the Modal */}
              <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 sm:p-5 shadow-xs">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    id="privacy-consent-checkbox"
                    checked={privacyCheckbox}
                    onChange={(e) => setPrivacyCheckbox(e.target.checked)}
                    className="w-5 h-5 rounded-lg border-emerald-400 text-emerald-700 focus:ring-emerald-500 mt-0.5 cursor-pointer shrink-0"
                  />
                  <span className="text-xs sm:text-sm font-black text-emerald-950 leading-snug">
                    I have read, understood, and accept the CvSU Naic Data Privacy Notice and Terms of Consent. (Required)
                  </span>
                </label>
              </div>
            </div>

            {/* Footer Modal Actions */}
            <div className="p-3.5 sm:p-5 bg-gray-50 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <span className="text-[10px] sm:text-xs text-gray-500 font-medium text-center sm:text-left order-2 sm:order-1">
                Republic Act No. 10173 (Data Privacy Act) &amp; Republic Act No. 9163 (NSTP Act)
              </span>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto justify-end order-1 sm:order-2">
                <button
                  type="button"
                  disabled={!privacyCheckbox && !agreedToTerms}
                  onClick={() => {
                    setAgreedToTerms(true);
                    setPrivacyCheckbox(true);
                    setShowTermsModal(false);
                    showToast('Data Privacy Notice accepted. You may now proceed with the enrollment form.', 'success');
                  }}
                  className={`w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl font-black text-xs shadow-md transition-all inline-flex items-center justify-center gap-1.5 order-1 sm:order-2 ${
                    privacyCheckbox || agreedToTerms
                      ? 'bg-gradient-to-r from-emerald-800 to-teal-800 hover:from-emerald-700 hover:to-teal-700 text-white cursor-pointer active:scale-95'
                      : 'bg-gray-300 text-gray-500 cursor-not-allowed opacity-60'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Accept &amp; Proceed to Enrollment</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!agreedToTerms) {
                      navigate('/');
                    } else {
                      setShowTermsModal(false);
                    }
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold text-xs rounded-xl transition-all cursor-pointer text-center order-2 sm:order-1"
                >
                  {agreedToTerms ? 'Close' : 'Decline & Return Home'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Component Selection Confirmation Modal */}
      {pendingTrack && (
        <div
          className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in"
          onClick={() => setPendingTrack(null)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md border border-emerald-100 overflow-hidden text-center p-6 sm:p-8 animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg sm:text-xl font-black text-emerald-950 mb-2">
              Confirm Selected NSTP Component
            </h3>

            <p className="text-gray-600 text-xs sm:text-sm font-medium leading-relaxed mb-4">
              Are you sure you want to select <strong className="text-emerald-900 font-black">{pendingTrack.title} ({pendingTrack.subtitle})</strong> as your official NSTP Component?
            </p>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 mb-6 text-left text-xs font-semibold text-emerald-900">
              <span className="font-extrabold uppercase tracking-wider text-[10px] text-emerald-700 block mb-1">Component Overview:</span>
              <p className="text-emerald-800 leading-normal">{pendingTrack.desc}</p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => setPendingTrack(null)}
                className="flex-1 py-3 px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs sm:text-sm rounded-xl transition-all cursor-pointer"
              >
                Change Component
              </button>
              <button
                type="button"
                onClick={() => {
                  const upd = { ...formData, nstpComponent: pendingTrack.id };
                  setFormData(upd);
                  localStorage.setItem('enrollmentFormData', JSON.stringify(upd));
                  setPendingTrack(null);
                  showToast(`${pendingTrack.title} component selected successfully!`, 'success');
                }}
                className="flex-1 py-3 px-4 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Confirm Component
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Document / 2x2 Photo Inspection Lightbox Modal */}
      {previewPhotoModal && (
        <div
          className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-6 animate-fade-in"
          onClick={() => setPreviewPhotoModal(null)}
        >
          <div
            className="bg-emerald-950 rounded-3xl border border-emerald-700/80 shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 sm:p-5 bg-emerald-900/90 flex items-center justify-between text-white border-b border-emerald-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                  <Eye className="w-4 h-4 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black truncate">{previewPhotoModal.title}</h3>
                  <p className="text-[10px] sm:text-xs text-emerald-300 font-medium">Full Attachment Preview &amp; Document Quality Check</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhotoModal(null)}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-emerald-800 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer shrink-0"
                aria-label="Close Preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Image Body */}
            <div className="p-2 sm:p-4 bg-gray-950 flex-1 overflow-auto flex items-center justify-center min-h-[320px] max-h-[72vh] touch-pan-x touch-pan-y">
              {typeof previewPhotoModal.src === 'string' && previewPhotoModal.src.startsWith('data:application/pdf') ? (
                <div className="w-full h-full min-h-[400px]">
                  <iframe src={previewPhotoModal.src} title="PDF Document Preview" className="w-full h-[65vh] rounded-2xl border border-white/10" />
                </div>
              ) : (
                <img
                  src={previewPhotoModal.src}
                  alt={previewPhotoModal.title}
                  className="max-h-[70vh] sm:max-h-[72vh] max-w-full w-auto h-auto object-contain rounded-2xl shadow-2xl border border-white/10"
                  style={{ touchAction: 'pinch-zoom' }}
                />
              )}
            </div>

            {/* Action Footer */}
            <div className="p-4 sm:p-5 bg-emerald-950 border-t border-emerald-800/80 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPreviewPhotoModal(null)}
                className="w-full sm:w-auto px-5 py-2.5 bg-emerald-900 hover:bg-emerald-800 text-emerald-100 font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Form</span>
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewPhotoModal.type;
                    setPreviewPhotoModal(null);
                    startLiveCamera(target, 'environment');
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-emerald-950 font-black rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                >
                  <Camera className="w-4 h-4" />
                  <span>Retake Photo</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = previewPhotoModal.type;
                    setPreviewPhotoModal(null);
                    if (target === 'idphoto') idPhotoInputRef.current?.click();
                    else photoInputRef.current?.click();
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 bg-emerald-800 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload File</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = previewPhotoModal.type;
                    if (target === 'idphoto') setIdPhoto2x2(null);
                    else setRegistrationPhoto(null);
                    setPreviewPhotoModal(null);
                  }}
                  className="flex-1 sm:flex-none px-4 py-2.5 bg-red-900/80 hover:bg-red-800 text-red-200 hover:text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Photo</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ── Sample Registration Form (COR) Visual Specimen & Guide Modal ── */}
      {showSampleCorModal && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-6 animate-fade-in overflow-y-auto"
          onClick={() => setShowSampleCorModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-emerald-200 my-auto animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-emerald-900 text-white p-4 sm:p-5 flex items-center justify-between border-b border-emerald-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black tracking-tight flex items-center gap-2 flex-wrap">
                    <span>Official Registration Form (COR) Specimen &amp; Guide</span>
                    <span className="text-[11px] font-bold text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/30">Official Specimen</span>
                  </h3>
                  <p className="text-[11px] sm:text-xs text-emerald-200 font-medium">
                    Guidelines and instructions for submitting a clear copy of your CvSU Certificate of Registration (COR).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSampleCorModal(false)}
                className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 max-h-[75vh] overflow-y-auto space-y-5 bg-slate-50/50">

              {/* Document Specimen Preview from Actual CvSU Naic Registration Form PDF */}
              <div className="bg-white rounded-2xl p-3 sm:p-4 border-2 border-emerald-300 shadow-md font-sans text-slate-800 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-gray-200">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Official CvSU Naic COR Specimen
                    </span>
                    <span className="text-[11px] text-gray-500 font-semibold hidden sm:inline">
                      (Certificate of Registration)
                    </span>
                  </div>
                  <a
                    href={`${import.meta.env.BASE_URL}id-photos/sample-cor.jpg`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 underline flex items-center gap-1"
                  >
                    <span>View Full Size</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {/* Real High-Resolution Specimen Image from BELEN_RICHARD_M.pdf */}
                <div className="relative rounded-xl overflow-hidden border border-gray-300 bg-gray-100 shadow-inner group">
                  <img
                    src={`${import.meta.env.BASE_URL}id-photos/sample-cor.jpg`}
                    alt="Official CvSU Certificate of Registration (COR) Specimen"
                    className="w-full h-auto max-h-[480px] object-contain mx-auto transition-transform duration-300 group-hover:scale-[1.01]"
                    loading="eager"
                  />

                  {/* Floating callout badges highlighting key inspection areas */}
                  <div className="absolute top-3 left-3 bg-emerald-900/90 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg backdrop-blur-xs border border-emerald-700/80 shadow-md flex items-center gap-1.5 pointer-events-none">
                    <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                    <span>1. Student No. &amp; Full Name</span>
                  </div>

                  <div className="absolute top-1/3 left-3 bg-emerald-900/90 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg backdrop-blur-xs border border-emerald-700/80 shadow-md flex items-center gap-1.5 pointer-events-none">
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    <span>2. Enrolled NSTP Subject Line</span>
                  </div>

                  <div className="absolute bottom-3 left-3 bg-emerald-900/90 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg backdrop-blur-xs border border-emerald-700/80 shadow-md flex items-center gap-1.5 pointer-events-none">
                    <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                    <span>3. Official "ENROLLED" Registrar Stamp</span>
                  </div>
                </div>
              </div>

              {/* Guidelines / Tips Checklist - Dual English & Filipino */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 bg-emerald-50/80 rounded-2xl border border-emerald-200 text-xs text-emerald-950">
                  <p className="font-black text-emerald-900 flex items-center gap-1.5 mb-2">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>DOs (MGA DAPAT GAWIN):</span>
                  </p>
                  <ul className="space-y-2.5 text-[11px] text-emerald-900/90 font-medium">
                    <li>
                      <span className="font-bold text-emerald-950">• Capture the full page of your COR.</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal mt-0.5">
                        🇵🇭 <em>Kuhanan ang buong pahina mula itaas hanggang ibaba ng papel.</em>
                      </span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">• Ensure Student Number, Name, &amp; Subjects are clear.</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal mt-0.5">
                        🇵🇭 <em>Siguraduhing malinaw at nababasa ang datos; iwasan ang malabo o pixelated.</em>
                      </span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">• Place document flat under bright, even lighting.</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal mt-0.5">
                        🇵🇭 <em>Ilapag sa patag at maliwanag na lugar; iwasan ang anino at masilaw na flash.</em>
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="p-3.5 bg-red-50/80 rounded-2xl border border-red-200 text-xs text-red-950">
                  <p className="font-black text-red-900 flex items-center gap-1.5 mb-2">
                    <X className="w-4 h-4 text-red-600 shrink-0" />
                    <span>DON'Ts (MGA BAWAL):</span>
                  </p>
                  <ul className="space-y-2.5 text-[11px] text-red-900/90 font-medium">
                    <li>
                      <span className="font-bold text-red-950">• DO NOT upload 2x2 photos or selfies here.</span>
                      <span className="block text-[10.5px] text-red-700 font-normal mt-0.5">
                        🇵🇭 <em>Bawal ang selfie o 2x2 picture dito; sa kasunod na Step 6 ito ilalagay.</em>
                      </span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">• DO NOT upload social media / chat screenshots.</span>
                      <span className="block text-[10.5px] text-red-700 font-normal mt-0.5">
                        🇵🇭 <em>Bawal ang screenshot ng Messenger/FB; tanging opisyal na COR lamang.</em>
                      </span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">• DO NOT submit cropped, dark, or obscured copies.</span>
                      <span className="block text-[10.5px] text-red-700 font-normal mt-0.5">
                        🇵🇭 <em>Bawal ang putol o madilim na papel; madedeklina kapag hindi mabasa ang datos.</em>
                      </span>
                    </li>
                  </ul>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="bg-gray-100 p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-gray-200">
              <span className="text-[11px] sm:text-xs text-gray-600 font-medium text-center sm:text-left leading-relaxed">
                Ensure your document matches CvSU specifications before proceeding.
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setShowSampleCorModal(false)}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmCorAction}
                  className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-2 shadow-sm active:scale-95"
                >
                  {corGuideAction === 'camera' ? (
                    <>
                      <Camera className="w-4 h-4 text-amber-300" />
                      <span>Confirm &amp; Open Camera</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>Confirm &amp; Choose File</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ── Official 2x2 ID Photo Specimen & Guide Modal ── */}
      {showSample2x2Modal && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-6 animate-fade-in overflow-y-auto"
          onClick={() => setShowSample2x2Modal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl border border-emerald-200 my-auto animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-emerald-900 text-white p-4 sm:p-5 flex items-center justify-between border-b border-emerald-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black tracking-tight flex items-center gap-2 flex-wrap">
                    <span>Official 2x2 ID Photo Specimen &amp; Guide</span>
                    <span className="text-[11px] font-bold text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/30">Official Specimen</span>
                  </h3>
                  <p className="text-[11px] sm:text-xs text-emerald-200 font-medium">
                    Guidelines and standards for submitting an official 2x2 portrait photo for your NSTP ID Card.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSample2x2Modal(false)}
                className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 max-h-[75vh] overflow-y-auto space-y-5 bg-slate-50/50">

              {/* Photo Visual Specimen Cards - Real Female & Male Examples */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-200 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div className="inline-flex items-center gap-1.5 bg-emerald-100 text-emerald-900 text-[11px] font-black uppercase px-2.5 py-1 rounded-full w-fit">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Official 2x2 ID Photo Specimens</span>
                  </div>
                  <span className="text-[11px] font-bold text-gray-500">
                    White Background • White Collared Attire
                  </span>
                </div>

                {/* Side-by-Side 2x2 Photo Specimens */}
                <div className="grid grid-cols-2 gap-3 sm:gap-5">
                  {/* Female Student 2x2 Specimen */}
                  <div className="bg-slate-50 border border-emerald-200/90 rounded-2xl p-3 text-center flex flex-col items-center shadow-xs">
                    <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl border-4 border-emerald-600/30 bg-white p-1 shrink-0 shadow-md relative overflow-hidden mb-2">
                      <img
                        src={`${import.meta.env.BASE_URL}id-photos/sample-2x2-female.jpg`}
                        alt="Female 2x2 ID Specimen"
                        className="w-full h-full object-cover rounded-xl"
                      />
                      <div className="absolute top-1.5 right-1.5 bg-emerald-700 text-white text-[8px] font-black px-1.5 py-0.5 rounded shadow-xs uppercase">
                        Female
                      </div>
                    </div>
                    <h5 className="text-xs sm:text-sm font-black text-emerald-950">
                      Female Student
                    </h5>
                    <p className="text-[10px] sm:text-[11px] text-gray-600 font-medium mt-0.5 leading-snug">
                      White collared blouse, hair tucked behind ears, facing forward.
                    </p>
                  </div>

                  {/* Male Student 2x2 Specimen */}
                  <div className="bg-slate-50 border border-emerald-200/90 rounded-2xl p-3 text-center flex flex-col items-center shadow-xs">
                    <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl border-4 border-emerald-600/30 bg-white p-1 shrink-0 shadow-md relative overflow-hidden mb-2">
                      <img
                        src={`${import.meta.env.BASE_URL}id-photos/sample-2x2-male.jpg`}
                        alt="Male 2x2 ID Specimen"
                        className="w-full h-full object-cover rounded-xl"
                      />
                      <div className="absolute top-1.5 right-1.5 bg-emerald-700 text-white text-[8px] font-black px-1.5 py-0.5 rounded shadow-xs uppercase">
                        Male
                      </div>
                    </div>
                    <h5 className="text-xs sm:text-sm font-black text-emerald-950">
                      Male Student
                    </h5>
                    <p className="text-[10px] sm:text-[11px] text-gray-600 font-medium mt-0.5 leading-snug">
                      White collared polo, neat haircut, looking directly into camera.
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-emerald-50/80 border border-emerald-200/80 rounded-xl text-left">
                  <p className="text-xs text-emerald-950 font-bold leading-relaxed">
                    💡 <strong>Important Note:</strong> This photo is printed directly onto your official PVC NSTP ID Card. Make sure it has a solid white background, no shadows, and follows all guidelines below.
                  </p>
                </div>
              </div>

              {/* Requirement Bullet Points - Dual English & Filipino */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl">
                  <p className="font-black text-emerald-950 text-xs flex items-center gap-1.5 mb-2">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>DOs (MGA DAPAT GAWIN):</span>
                  </p>
                  <ul className="space-y-2 text-[11px] text-emerald-900/90 font-medium">
                    <li>
                      <span className="font-bold text-emerald-950">✓ Plain solid white background</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal">🇵🇭 <em>Malinis na puting background lamang.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">✓ White polo, polo shirt, or blouse with collar</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal">🇵🇭 <em>Puting polo o blouse na may kwelyo.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">✓ Face &amp; eyes looking straight ahead</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal">🇵🇭 <em>Nakaharap nang diretso ang mukha at mga mata.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">✓ Neutral/formal expression, mouth closed</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal">🇵🇭 <em>Pormal na ekspresyon, nakasara ang bibig.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-emerald-950">✓ Both ears clearly visible</span>
                      <span className="block text-[10.5px] text-emerald-700 font-normal">🇵🇭 <em>Nakalantad ang magkabilang tainga (hawiin ang buhok).</em></span>
                    </li>
                  </ul>
                </div>

                <div className="p-3.5 bg-red-50/80 border border-red-200 rounded-2xl">
                  <p className="font-black text-red-950 text-xs flex items-center gap-1.5 mb-2">
                    <X className="w-4 h-4 text-red-600 shrink-0" />
                    <span>DON'Ts (MGA BAWAL):</span>
                  </p>
                  <ul className="space-y-2 text-[11px] text-red-900/90 font-medium">
                    <li>
                      <span className="font-bold text-red-950">✗ NO colored backgrounds or patterned walls</span>
                      <span className="block text-[10.5px] text-red-700 font-normal">🇵🇭 <em>Bawal ang may kulay na dingding, kurtina, o pader.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">✗ NO selfies, tilted angles, or hand poses</span>
                      <span className="block text-[10.5px] text-red-700 font-normal">🇵🇭 <em>Bawal ang selfie, nakatagilid ang ulo, o may peace sign.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">✗ NO eyeglasses, sunglasses, or hats/caps</span>
                      <span className="block text-[10.5px] text-red-700 font-normal">🇵🇭 <em>Bawal ang nakasalamin, sunglasses, o may sumbrero/bonnet.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">✗ NO sando, sleeveless, or casual home clothes</span>
                      <span className="block text-[10.5px] text-red-700 font-normal">🇵🇭 <em>Bawal ang sando, sleeveless, o pambahay na damit.</em></span>
                    </li>
                    <li>
                      <span className="font-bold text-red-950">✗ NO full-body or half-body photos</span>
                      <span className="block text-[10.5px] text-red-700 font-normal">🇵🇭 <em>Bawal ang buong katawan (dapat dibdib pataas lamang).</em></span>
                    </li>
                  </ul>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="bg-gray-100 p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-gray-200">
              <span className="text-[11px] sm:text-xs text-gray-600 font-medium text-center sm:text-left leading-relaxed">
                Ensure your 2x2 photo matches CvSU specifications before proceeding.
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setShowSample2x2Modal(false)}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirm2x2Action}
                  className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-2 shadow-sm active:scale-95"
                >
                  {photoGuideAction === 'camera' ? (
                    <>
                      <Camera className="w-4 h-4 text-amber-300" />
                      <span>Confirm &amp; Open Camera</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>Confirm &amp; Choose 2x2 Photo</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Footer Bar matching Landing Page footer */}
      <footer className="bg-emerald-950 text-white border-t border-emerald-900 py-6 px-4 sm:px-8 lg:px-12 shrink-0 mt-12 w-full text-center">
        <div className="w-full flex flex-col items-center justify-center gap-1 text-xs text-emerald-400 font-medium text-center">
          <p className="tracking-wide">© {new Date().getFullYear()} Cavite State University - Naic Campus • NSTP System</p>
          <p className="text-[11px] text-emerald-300/70">Official National Service Training Program Portal • All Rights Reserved</p>
        </div>
      </footer>
    </div>
  );
}

export default Enrollment;
