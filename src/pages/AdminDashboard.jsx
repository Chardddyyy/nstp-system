import { useAuth } from '../context/AuthContext';
import { archivesAPI, auditLogsAPI, DEFAULT_PAST_BATCHES } from '../services/api';
import Sidebar from '../components/layout/Sidebar';
import ArchiveStudentsTable from '../components/ArchiveStudentsTable';
import {
  Users, FileText, MessageSquare,
  User, Shield,
  BookOpen, Bell, Calendar, X, CheckCircle, CheckCircle2, Power, Settings, Settings2, AlertCircle, AlertTriangle, Trash2, CheckSquare, Square,
  BarChart3, PieChart, Archive, RotateCcw, History, ChevronDown, ChevronUp, Menu, MailOpen, Search, Clock, Download, FileCheck,
  HeartPulse, Phone, Activity, GraduationCap, Heart, ClipboardList, Maximize2, Eye, ZoomIn, QrCode, Award, FileSpreadsheet,
  Filter
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect, useMemo, useRef } from 'react';
import { getEnrollmentSchedule, saveEnrollmentSchedule, calculateEnrollmentStatus, syncEnrollmentScheduleFromServer } from '../utils/enrollmentSchedule';
import { downloadOfficialLetter } from '../utils/letterDocumentGenerator';
import { downloadChedFormAExcel, downloadChedFormBExcel } from '../utils/chedExportGenerator';
import { downloadChedFormAPdf, downloadChedFormBPdf } from '../utils/chedPdfGenerator';
import { getRegformAuditStatus, useRegformAuditor } from '../utils/documentValidation';
import { isNotificationAllowedForRole } from '../utils/notificationFilter';
import { getPhilippineHolidaysForBatch } from '../data/philippineHolidays';

const OFFICIAL_PROGRAMS = ['BSIT', 'BSCS', 'BSFAS', 'BSHM', 'BSBA', 'BEED Science', 'BSED'];

function toTitleCase(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .trim()
    .toLowerCase()
    .replace(/(?:^|[\s,.\-/()#])([a-zñà-öø-ÿ])/gi, (match) => match.toUpperCase())
    .replace(/\b(ii|iii|iv|vi|vii|viii|ix|x)\b/gi, (roman) => roman.toUpperCase())
    .replace(/\b(jr|sr)\b/gi, (sfx) => sfx.charAt(0).toUpperCase() + sfx.slice(1).toLowerCase());
}

function getStudentProgram(s) {
  const raw = String(s?.program || s?.course || s?.degreeProgram || s?.degree_program || '').trim();
  if (!raw) return 'BSIT';
  const upper = raw.toUpperCase();
  if (upper === 'BSIT' || upper.includes('INFORMATION TECH') || upper.includes('INFO TECH') || (upper.includes('IT') && !upper.includes('HOSP') && !upper.includes('ADMIN') && !upper.includes('SECUR'))) return 'BSIT';
  if (upper === 'BSCS' || upper.includes('COMPUTER SCI')) return 'BSCS';
  if (upper === 'BSFAS' || upper.includes('FISHER') || upper.includes('AQUATIC')) return 'BSFAS';
  if (upper === 'BSHM' || upper.includes('HOSPITALITY') || upper.includes('HOTEL')) return 'BSHM';
  if (upper === 'BSBA' || upper.includes('BUSINESS') || upper.includes('ADMINISTRATION') || upper.includes('ENTREP')) return 'BSBA';
  if (upper === 'BEED' || upper === 'BEED SCIENCE' || upper.includes('ELEMENTARY')) return 'BEED Science';
  if (upper === 'BSED' || upper.includes('SECONDARY') || upper.includes('EDUCATION')) return 'BSED';
  if (upper.includes('CRIM')) return 'BS Crim';
  return raw;
}

function parseBatchSortKey(batchStr) {
  const str = String(batchStr || '').trim();
  const yearMatch = str.match(/(\d{4})/);
  const startYear = yearMatch ? parseInt(yearMatch[1], 10) : 2000;
  const semScore = /2nd|second/i.test(str) ? 2 : /1st|first/i.test(str) ? 1 : 0;
  return startYear * 10 + semScore;
}

import { getAvatarSrc } from '../utils/avatars';

function RegistrationDocumentPreview({ documentUrl, onExpand, isFullscreen = false }) {
  const canvasRef = useRef(null);
  const isPdf = typeof documentUrl === 'string' && (documentUrl.startsWith('data:application/pdf') || documentUrl.endsWith('.pdf'));
  const [renderStatus, setRenderStatus] = useState('loading'); // 'loading' | 'rendered' | 'fallback'

  useEffect(() => {
    let isMounted = true;
    if (!isPdf || !documentUrl) {
      return;
    }

    const renderPdf = async () => {
      try {
        let pdfjs = window.pdfjsLib;
        if (!pdfjs) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
            script.onload = () => {
              if (window.pdfjsLib) {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                resolve();
              } else reject(new Error('PDF.js missing'));
            };
            script.onerror = reject;
            document.head.appendChild(script);
          });
          pdfjs = window.pdfjsLib;
        }

        const base64Index = documentUrl.indexOf('base64,');
        const base64Data = base64Index !== -1 ? documentUrl.substring(base64Index + 7) : documentUrl;
        const raw = atob(base64Data);
        const uint8 = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) uint8[i] = raw.charCodeAt(i);

        const pdf = await pdfjs.getDocument({ data: uint8 }).promise;
        const page = await pdf.getPage(1);
        const scale = isFullscreen ? 2.2 : 1.8;
        const viewport = page.getViewport({ scale });

        if (!isMounted || !canvasRef.current) return;
        const canvas = canvasRef.current;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport }).promise;
        if (isMounted) setRenderStatus('rendered');
      } catch (err) {
        console.warn('PDF canvas render fallback:', err);
        if (isMounted) setRenderStatus('fallback');
      }
    };

    renderPdf();
    return () => { isMounted = false; };
  }, [documentUrl, isPdf, isFullscreen]);

  if (!documentUrl) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
        <p className="text-xs font-bold text-amber-800">No registration form photo submitted by applicant</p>
      </div>
    );
  }

  if (isPdf) {
    if (isFullscreen) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-2">
          {renderStatus === 'loading' && (
            <div className="py-12 flex flex-col items-center justify-center text-emerald-300 gap-3">
              <div className="w-9 h-9 border-3 border-emerald-400 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-sm font-bold">Rendering Document High-Resolution Image...</p>
            </div>
          )}
          <div className="w-full h-full overflow-auto flex items-center justify-center">
            <canvas
              ref={canvasRef}
              className={`max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl bg-white ${renderStatus === 'rendered' ? 'block' : 'hidden'}`}
            />
            {renderStatus === 'fallback' && (
              <iframe
                src={documentUrl}
                title="Registration Form PDF Fullscreen"
                className="w-full h-[80vh] rounded-xl border border-gray-700 bg-white"
              />
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        <div
          className="relative rounded-2xl overflow-hidden border border-emerald-300 shadow-md bg-white cursor-zoom-in group max-h-[500px] flex flex-col items-center justify-center p-2"
          onClick={onExpand}
        >
          {renderStatus === 'loading' && (
            <div className="py-12 flex flex-col items-center justify-center text-emerald-800 gap-2">
              <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-xs font-bold">Rendering Registration Form Image...</p>
            </div>
          )}

          <canvas
            ref={canvasRef}
            className={`w-full max-w-full max-h-[460px] object-contain rounded-xl ${renderStatus === 'rendered' ? 'block' : 'hidden'}`}
          />

          {renderStatus === 'fallback' && (
            <iframe
              src={documentUrl}
              title="PDF Registration Form Preview"
              className="w-full h-80 sm:h-96 rounded-xl border border-gray-200 bg-white"
            />
          )}

          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
            <span className="bg-white text-emerald-950 text-xs font-black px-3.5 py-1.5 rounded-full shadow-lg border border-emerald-300 flex items-center gap-1.5">
              🔍 Click to View Fullscreen
            </span>
          </div>
        </div>
        <p className="text-[11px] text-gray-500 text-center font-medium">
          Instant Document Preview loaded. Click photo or button to view fullscreen.
        </p>
      </div>
    );
  }

  return (
    <div
      className="relative rounded-2xl overflow-hidden border border-emerald-300 bg-gray-900/5 shadow-md cursor-zoom-in group"
      onClick={onExpand}
    >
      <div className="absolute top-2.5 left-2.5 z-10 bg-blue-900/90 text-white text-[10.5px] font-bold px-2.5 py-1 rounded-lg backdrop-blur-xs border border-blue-400/80 shadow-md flex items-center gap-1.5 pointer-events-none">
        <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse"></span>
        <span>Check Blue &ldquo;ENROLLED / REGISTERED&rdquo; Watermark</span>
      </div>
      <img
        src={documentUrl}
        alt="Submitted Registration Form Proof"
        className="w-full max-h-[450px] sm:max-h-[520px] object-contain mx-auto transition-transform duration-200 group-hover:scale-[1.01]"
      />
      <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
        <span className="bg-white text-emerald-950 text-xs font-black px-3.5 py-1.5 rounded-full shadow-lg border border-emerald-300 flex items-center gap-1.5">
          🔍 Click to View Fullscreen
        </span>
      </div>
    </div>
  );
}

const getAvailableSectionsForDept = (dept, count = 10) => {
  const d = String(dept || '').trim().toUpperCase();
  if (['CWTS', 'LTS', 'ROTC'].includes(d)) {
    return Array.from({ length: count }, (_, i) => `${d} ${i + 1}`);
  }
  return [];
};

function AdminDashboard() {
  const {
    user,
    logout,
    clearBatchData,
    students = [],
    reports = [],
    allUsers = [],
    pendingEnrollments = [],
    approveEnrollment,
    declineEnrollment,
    refreshData,
    archivedYears = [],
    currentBatch = '2026-2027 1st Semester',
    notifications = [],
    messages = {},
    conversations = [],
    startConversation,
    setNotifications,
    deleteNotifications,
    markAllNotificationsRead,
    viewingArchive,
    archiveViewData,
    setViewingArchive,
    setArchiveViewData,
    showToast,
    updateActiveBatchRange
  } = useAuth() || {};
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const safeArchivedYears = useMemo(() => {
    const rawList = Array.isArray(archivedYears) && archivedYears.length > 0
      ? archivedYears
      : DEFAULT_PAST_BATCHES;

    // Filter out obsolete batches that have no student records and no semester identifier
    const valid = rawList.filter(item => {
      const y = String(item.year || item).trim();
      const hasSemester = /1st|2nd|semester|sem/i.test(y);
      const totalCount = (item.data?.cwts || 0) + (item.data?.lts || 0) + (item.data?.rotc || 0) + (item.students || 0) + (item.cwts || 0) + (item.lts || 0) + (item.rotc || 0) + (item.studentData?.length || item.data?.studentData?.length || 0);
      return hasSemester || totalCount > 0;
    });

    return valid.length > 0 ? valid : DEFAULT_PAST_BATCHES;
  }, [archivedYears]);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [selectedNotifications, setSelectedNotifications] = useState([]);
  const [selectedMessages, setSelectedMessages] = useState([]);

  const isMessageNotification = (n) => n?.type === 'message' || Boolean(n?.conversationId);

  const [activeNotifTab, setActiveNotifTab] = useState('all');

  const systemNotifications = useMemo(() => {
    return (notifications || []).filter(n => !isMessageNotification(n) && isNotificationAllowedForRole(n, user));
  }, [notifications, user]);

  const messageNotifications = useMemo(() => {
    const myId = String(user?.id || user?._id || '');
    return (notifications || []).filter(n => {
      if (!isMessageNotification(n)) return false;
      const sId = String(n.senderId || n.sender_id || '');
      if (myId && sId && sId === myId) return false;
      if (user?.name && n.senderName && (n.senderName === user.name || n.senderName.toLowerCase() === user.name.toLowerCase())) return false;
      if (user?.name && typeof n.title === 'string' && n.title.toLowerCase().includes(user.name.toLowerCase())) return false;
      if (user?.role === 'admin' && (n.senderName === 'Admin' || n.senderName === 'NSTP Administrator')) return false;
      if (user?.role === 'admin' && typeof n.title === 'string' && (n.title.includes('NSTP Administrator') || n.title.includes('Admin'))) return false;
      return true;
    });
  }, [notifications, user]);

  const systemUnreadCount = useMemo(() => {
    return systemNotifications.filter(n => !n.read).length;
  }, [systemNotifications]);

  const activeBellNotifications = useMemo(() => {
    if (activeNotifTab === 'unread') return systemNotifications.filter(n => !n.read);
    return systemNotifications;
  }, [activeNotifTab, systemNotifications]);

  const unreadCount = useMemo(() => {
    return systemUnreadCount;
  }, [systemUnreadCount]);

  const [readTick, setReadTick] = useState(0);

  useEffect(() => {
    const handleReadEvent = () => setReadTick(t => t + 1);
    window.addEventListener('nstp_conversation_read', handleReadEvent);
    window.addEventListener('storage', handleReadEvent);
    return () => {
      window.removeEventListener('nstp_conversation_read', handleReadEvent);
      window.removeEventListener('storage', handleReadEvent);
    };
  }, []);

  const messageUnreadCount = useMemo(() => {
    void readTick;
    if (!user) return 0;
    const currentUserId = String(user.id || user._id || '');

    let readMap = {};
    if (typeof window !== 'undefined') {
      try {
        readMap = JSON.parse(localStorage.getItem(`nstp_read_conversations_${user.id}`) || '{}');
      } catch { }
    }

    const userConvIdSet = new Set();
    if (Array.isArray(conversations)) {
      conversations.forEach(c => {
        if (c && c.id) userConvIdSet.add(String(c.id));
      });
    }

    const isUserConversation = (convIdStr) => {
      if (!convIdStr) return false;
      if (userConvIdSet.has(convIdStr)) return true;
      if (convIdStr.startsWith('group-')) return true;
      const parts = convIdStr.split('-');
      if (parts.length === 2 && (parts[0] === currentUserId || parts[1] === currentUserId)) {
        return true;
      }
      return false;
    };

    const notifCount = messageNotifications.filter(n => {
      if (n.read) return false;
      const sId = String(n.senderId || n.sender_id || '');
      if (sId && sId === currentUserId) return false;
      const cId = n.conversationId ? String(n.conversationId) : null;
      if (cId && !isUserConversation(cId)) return false;

      if (cId && readMap[cId]) {
        const lastRead = new Date(readMap[cId]).getTime();
        const notifTime = new Date(n.createdAt || n.time || 0).getTime();
        if (lastRead > 0 && notifTime > 0 && notifTime <= lastRead) return false;
      }
      return true;
    }).length;

    let storeCount = 0;
    if (messages && typeof window !== 'undefined') {
      try {
        Object.entries(messages).forEach(([convId, msgList]) => {
          const convIdStr = String(convId);
          if (!isUserConversation(convIdStr)) return;
          if (!Array.isArray(msgList)) return;
          const lastReadTime = readMap[convIdStr] ? new Date(readMap[convIdStr]).getTime() : 0;
          msgList.forEach(m => {
            if (m.type === 'deleted' || m.is_deleted) return;
            const sId = String(m.sender_id || m.senderId || '');
            if (!sId || sId === currentUserId) return;
            const mTime = new Date(m.created_at || m.timestamp || 0).getTime();
            if (mTime > lastReadTime) {
              storeCount++;
            }
          });
        });
      } catch { }
    }
    return Math.max(notifCount, storeCount);
  }, [messageNotifications, messages, conversations, user, readTick]);

  // Real-time RegForm document validator audit hook
  const regformAudits = useRegformAuditor(pendingEnrollments);

  // Enrollment Timed Schedule & Portal Control
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleConfig, setScheduleConfig] = useState(() => getEnrollmentSchedule());
  const [scheduleStatus, setScheduleStatus] = useState(() => calculateEnrollmentStatus());

  useEffect(() => {
    // Initial sync from server API on mount
    syncEnrollmentScheduleFromServer().then(st => {
      if (st) {
        setScheduleStatus(st);
        setScheduleConfig(st.schedule || getEnrollmentSchedule());
      }
    });

    const handleScheduleChange = (e) => {
      if (e.detail) {
        setScheduleStatus(e.detail);
        setScheduleConfig(e.detail.schedule || getEnrollmentSchedule());
      }
    };
    window.addEventListener('nstp_enrollment_schedule_changed', handleScheduleChange);
    return () => window.removeEventListener('nstp_enrollment_schedule_changed', handleScheduleChange);
  }, []);

  // System Audit & Security Trail State
  const [showAuditLogModal, setShowAuditLogModal] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('all');

  const fetchAuditLogs = async () => {
    setLoadingAuditLogs(true);
    try {
      const logs = await auditLogsAPI.getLogs(150);
      setAuditLogs(Array.isArray(logs) ? logs : []);
    } catch (e) {
      console.warn('Error fetching audit logs:', e);
    } finally {
      setLoadingAuditLogs(false);
    }
  };


  const handleSaveSchedule = async (newConfig) => {
    setScheduleConfig(newConfig);
    const updatedStatus = await saveEnrollmentSchedule(newConfig);
    setScheduleStatus(updatedStatus);
    showNotif('success', `Enrollment Schedule Saved: Portal is ${updatedStatus.isOpen ? 'OPEN' : 'CLOSED'}`);
  };

  const quickForceOpen = async () => {
    const next = { ...scheduleConfig, mode: 'FORCE_OPEN' };
    setScheduleConfig(next);
    const updatedStatus = await saveEnrollmentSchedule(next);
    setScheduleStatus(updatedStatus);
  };

  const quickForceClose = async () => {
    const next = { ...scheduleConfig, mode: 'FORCE_CLOSE' };
    setScheduleConfig(next);
    const updatedStatus = await saveEnrollmentSchedule(next);
    setScheduleStatus(updatedStatus);
  };

  const _quickSetAuto = async () => {
    const next = { ...scheduleConfig, mode: 'AUTO' };
    setScheduleConfig(next);
    const updatedStatus = await saveEnrollmentSchedule(next);
    setScheduleStatus(updatedStatus);
  };

  // Close notification / message panels when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!showNotifications && !showMessages) return;
      if (e.target.closest('.notification-container') || e.target.closest('.message-notification-container')) return;
      setShowNotifications(false);
      setShowMessages(false);
      setSelectedNotifications([]);
      setSelectedMessages([]);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showNotifications, showMessages]);

  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [showArchiveDetails, setShowArchiveDetails] = useState(false);
  const [archiveExportModal, setArchiveExportModal] = useState(null); // { formType: 'Form A' | 'Form B', data: archiveViewData }
  const [archiveExportDept, setArchiveExportDept] = useState('All');
  const [isExportingArchive, setIsExportingArchive] = useState(false);
  const [showProgramAnalytics, setShowProgramAnalytics] = useState(true);
  const [barChartMode] = useState('vertical');
  const [showNewBatchConfirm, setShowNewBatchConfirm] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [selectedEnrollment, setSelectedEnrollment] = useState(null);
  const [assignNstpSection, setAssignNstpSection] = useState('');
  const [enrollmentDeptFilter, setEnrollmentDeptFilter] = useState('All');
  const [enrollmentPage, setEnrollmentPage] = useState(1);
  const [enrollmentReviewTab, setEnrollmentReviewTab] = useState('all'); // 'all' | 'docs' | 'academic'
  const [newBatchName, setNewBatchName] = useState('');
  const [newBatchSem, setNewBatchSem] = useState('2nd Semester');
  const [newBatchYearInput, setNewBatchYearInput] = useState('2025-2026');
  const [newBatchStartMonth, setNewBatchStartMonth] = useState(() => `${new Date().getFullYear()}-01`);
  const [newBatchEndMonth, setNewBatchEndMonth] = useState(() => `${new Date().getFullYear()}-05`);
  const [photoViewer, setPhotoViewer] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [showInstructorList, setShowInstructorList] = useState(false);

  const handleOpenUserChat = async (targetUser) => {
    setShowInstructorList(false);
    if (!targetUser) return;
    const targetUserId = Number(targetUser.id);

    // 1. Check if conversation already exists in active conversation list
    const existing = (conversations || []).find(c =>
      !c.isGroup && !c.is_group && (
        Number(c.participant_1_id) === targetUserId ||
        Number(c.participant_2_id) === targetUserId ||
        (Array.isArray(c.participants) && c.participants.map(Number).includes(targetUserId)) ||
        c.with === targetUser.name
      )
    );

    if (existing && existing.id) {
      try { localStorage.setItem('nstp_active_chat', String(existing.id)); } catch (_) {}
      navigate(`/chat?convId=${existing.id}`);
      return;
    }

    // 2. Start conversation via AuthContext if available
    if (typeof startConversation === 'function') {
      try {
        const created = await startConversation(targetUser);
        if (created && created.id) {
          try { localStorage.setItem('nstp_active_chat', String(created.id)); } catch (_) {}
          navigate(`/chat?convId=${created.id}`);
          return;
        }
      } catch (err) {
        console.warn('[AdminDashboard] startConversation error:', err);
      }
    }

    // 3. Fallback: navigate with user id query param so Chat page auto-initiates/selects
    navigate(`/chat?user=${targetUser.id}&name=${encodeURIComponent(targetUser.name || '')}`);
  };

  // Handle Escape key to close open overlays/modals in AdminDashboard
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (archiveExportModal) {
          setArchiveExportModal(null);
          return;
        }
        if (photoViewer) {
          setPhotoViewer(null);
          return;
        }
        if (confirmDialog) {
          setConfirmDialog(null);
          return;
        }
        if (selectedEnrollment) {
          setSelectedEnrollment(null);
          return;
        }
        if (scheduleModalOpen) {
          setScheduleModalOpen(false);
          return;
        }
        if (showInstructorList) {
          setShowInstructorList(false);
          return;
        }
        if (showArchiveModal) {
          setShowArchiveModal(false);
          return;
        }
        if (showArchiveDetails) {
          setShowArchiveDetails(false);
          return;
        }
        if (showNewBatchConfirm) {
          setShowNewBatchConfirm(false);
          return;
        }
        if (showNotifications) {
          setShowNotifications(false);
          return;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [archiveExportModal, photoViewer, confirmDialog, selectedEnrollment, scheduleModalOpen, showInstructorList, showArchiveModal, showArchiveDetails, showNewBatchConfirm, showNotifications]);

  // Synchronize assigned NSTP section when an enrollment is opened for review
  useEffect(() => {
    if (selectedEnrollment) {
      const track = String(selectedEnrollment.nstpComponent || selectedEnrollment.department || 'CWTS').toUpperCase().trim();
      const allowed = getAvailableSectionsForDept(track);
      const existing = selectedEnrollment.nstp_section || selectedEnrollment.section;
      if (existing && allowed.includes(existing)) {
        setAssignNstpSection(existing);
      } else {
        setAssignNstpSection(allowed[0] || `${track} 1`);
      }
    }
  }, [selectedEnrollment]);

  // Online Enrollment Portal Status Switch (stored in localStorage)
  const [_enrollmentOpen, _setEnrollmentOpen] = useState(() => {
    const saved = localStorage.getItem('nstp_enrollment_open');
    return saved !== null ? JSON.parse(saved) : true;
  });

  const _toggleEnrollmentStatus = () => {
    const next = !_enrollmentOpen;
    _setEnrollmentOpen(next);
    localStorage.setItem('nstp_enrollment_open', JSON.stringify(next));
  };
  const [enrollmentSearch, setEnrollmentSearch] = useState('');
  const [selectedComponentFilter, setSelectedComponentFilter] = useState('ALL');
  const [enrollmentClassFilter, setEnrollmentClassFilter] = useState('ALL'); // 'ALL' | 'Regular' | 'Cross'
  const [pendingClassFilter, setPendingClassFilter] = useState('ALL'); // 'ALL' | 'Regular' | 'Cross'
  const [showAnalytics, setShowAnalytics] = useState(true);
  const [enrollmentSortCol, setEnrollmentSortCol] = useState(null);
  const [enrollmentSortDir, setEnrollmentSortDir] = useState('asc');

  const handleSortEnrollment = (col) => {
    if (enrollmentSortCol === col) {
      if (enrollmentSortDir === 'asc') {
        setEnrollmentSortDir('desc');
      } else {
        setEnrollmentSortCol(null);
        setEnrollmentSortDir('asc');
      }
    } else {
      setEnrollmentSortCol(col);
      setEnrollmentSortDir('asc');
    }
  };

  const showNotif = (type, message) => {
    if (showToast) {
      showToast(message, type);
    }
  };

  const showConfirm = (message, onConfirm) => {
    setConfirmDialog({ message, onConfirm });
  };

  // Base active students, strictly excluding dropped students so they never count towards active metrics
  const activeStudentsBase = useMemo(() => {
    const raw = viewingArchive && archiveViewData?.studentData ? archiveViewData.studentData : students;
    return (raw || []).filter(s => s && s.status !== 'Dropped');
  }, [students, viewingArchive, archiveViewData]);

  // Classified active students based on Dashboard Toolbar selection
  const classifiedStudents = useMemo(() => {
    if (enrollmentClassFilter === 'Regular') {
      return activeStudentsBase.filter(s => !String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross'));
    }
    if (enrollmentClassFilter === 'Cross') {
      return activeStudentsBase.filter(s => String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross'));
    }
    return activeStudentsBase;
  }, [activeStudentsBase, enrollmentClassFilter]);

  // All hooks must be called before any early return
  // Calculate statistics from actual active classified data
  const stats = useMemo(() => {
    const crossStudents = classifiedStudents.filter(s => String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross'));
    const regularStudents = classifiedStudents.filter(s => !String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross'));
    return {
      totalStudents: classifiedStudents.length,
      regularStudents: regularStudents.length,
      cwtsStudents: classifiedStudents.filter(s => (s.department || s.nstpComponent) === 'CWTS').length,
      ltsStudents: classifiedStudents.filter(s => (s.department || s.nstpComponent) === 'LTS').length,
      rotcStudents: classifiedStudents.filter(s => (s.department || s.nstpComponent) === 'ROTC').length,
      crossStudents: crossStudents.length,
      crossCwts: crossStudents.filter(s => (s.department || s.nstpComponent) === 'CWTS').length,
      crossLts: crossStudents.filter(s => (s.department || s.nstpComponent) === 'LTS').length,
      crossRotc: crossStudents.filter(s => (s.department || s.nstpComponent) === 'ROTC').length,
      totalInstructors: allUsers.filter(u => u.role === 'instructor').length,
      pendingReports: reports.filter(r => !r.submissions || r.submissions.length === 0).length,
      unreadMessages: (notifications || []).filter(n => n.type === 'message' && !n.read).length
    };
  }, [classifiedStudents, allUsers, reports, notifications]);

  const displayStats = useMemo(() => {
    if (viewingArchive && archiveViewData && (!archiveViewData.studentData || archiveViewData.studentData.length === 0)) {
      const cwts = archiveViewData.data?.cwts || 0;
      const lts = archiveViewData.data?.lts || 0;
      const rotc = archiveViewData.data?.rotc || 0;
      return {
        totalStudents: archiveViewData.students || (cwts + lts + rotc),
        regularStudents: archiveViewData.students || (cwts + lts + rotc),
        cwtsStudents: cwts, ltsStudents: lts, rotcStudents: rotc,
        crossStudents: 0, crossCwts: 0, crossLts: 0, crossRotc: 0,
        totalInstructors: 0, pendingReports: 0, unreadMessages: 0
      };
    }
    return stats;
  }, [viewingArchive, archiveViewData, stats]);

  const programDeptStats = useMemo(() => {
    const source = classifiedStudents;

    // Group all students in source by normalized program
    const progMap = {};
    OFFICIAL_PROGRAMS.forEach(p => {
      progMap[p] = { program: p, total: 0, cwts: 0, lts: 0, rotc: 0 };
    });

    (source || []).forEach(s => {
      const prog = getStudentProgram(s);
      if (!progMap[prog]) {
        progMap[prog] = { program: prog, total: 0, cwts: 0, lts: 0, rotc: 0 };
      }
      progMap[prog].total += 1;
      const dept = String(s.department || s.nstpComponent || '').toUpperCase();
      if (dept.includes('CWTS')) progMap[prog].cwts += 1;
      else if (dept.includes('LTS')) progMap[prog].lts += 1;
      else if (dept.includes('ROTC')) progMap[prog].rotc += 1;
    });

    const mapped = Object.values(progMap).filter(p => p.total > 0);

    return mapped.sort((a, b) => {
      // Sort by active component so highest count is at the very top
      if (selectedComponentFilter === 'CWTS') return (b.cwts - a.cwts) || (b.total - a.total);
      if (selectedComponentFilter === 'LTS') return (b.lts - a.lts) || (b.total - a.total);
      if (selectedComponentFilter === 'ROTC') return (b.rotc - a.rotc) || (b.total - a.total);
      return b.total - a.total;
    });
  }, [classifiedStudents, selectedComponentFilter]);

  // Deep-link from notification or external navigation
  useEffect(() => {
    const view = searchParams.get('view');
    const enrollId = searchParams.get('enrollmentId');
    const search = searchParams.get('search') || searchParams.get('q');

    if (view === 'pending' || enrollId || search) {
      setTimeout(() => {
        const el = document.getElementById('pending-enrollments');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (search) setEnrollmentSearch(search);
        if (enrollId && pendingEnrollments.length > 0) {
          const found = pendingEnrollments.find(e => String(e.id) === String(enrollId));
          if (found) setSelectedEnrollment(found);
        }
      }, 350);
    }
  }, [searchParams, pendingEnrollments]);

  // Show loading while user context resolves
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }



  function notificationIdsMatch(a, b) {
    return String(a) === String(b);
  }

  function handleSelectNotification(id) {
    setSelectedNotifications(function (prev) {
      const has = prev.some(function (nId) { return notificationIdsMatch(nId, id); });
      if (has) {
        return prev.filter(function (nId) { return !notificationIdsMatch(nId, id); });
      }
      return prev.concat([id]);
    });
  }

  function handleSelectMessage(id) {
    setSelectedMessages(function (prev) {
      const has = prev.some(function (nId) { return notificationIdsMatch(nId, id); });
      if (has) {
        return prev.filter(function (nId) { return !notificationIdsMatch(nId, id); });
      }
      return prev.concat([id]);
    });
  }

  function handleSelectAll(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const list = activeBellNotifications;
    setSelectedNotifications(function (prev) {
      const allSelected = list.length > 0 && list.every(function (n) {
        return prev.some(function (sid) { return notificationIdsMatch(sid, n.id); });
      });
      if (allSelected) return [];
      return list.map(function (n) { return n.id; });
    });
  }

  function handleSelectAllMessages(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const list = messageNotifications;
    setSelectedMessages(function (prev) {
      const allSelected = list.length > 0 && list.every(function (n) {
        return prev.some(function (sid) { return notificationIdsMatch(sid, n.id); });
      });
      if (allSelected) return [];
      return list.map(function (n) { return n.id; });
    });
  }

  function handleDeleteSelected(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (deleteNotifications) {
      deleteNotifications(selectedNotifications);
    } else {
      const selectedSet = new Set(selectedNotifications.map(function (id) { return String(id); }));
      setNotifications(function (prev) {
        return (prev || []).filter(function (n) {
          return !selectedSet.has(String(n.id));
        });
      });
    }
    setSelectedNotifications([]);
  }

  function handleDeleteSelectedMessages(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (deleteNotifications) {
      deleteNotifications(selectedMessages);
    } else {
      const selectedSet = new Set(selectedMessages.map(function (id) { return String(id); }));
      setNotifications(function (prev) {
        return (prev || []).filter(function (n) {
          return !selectedSet.has(String(n.id));
        });
      });
    }
    setSelectedMessages([]);
  }

  function handleDeleteOne(e, id) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (deleteNotifications) {
      deleteNotifications([id]);
    } else {
      setNotifications(function (prev) {
        return (prev || []).filter(function (n) {
          return !notificationIdsMatch(n.id, id);
        });
      });
    }
    setSelectedNotifications(function (prev) {
      return prev.filter(function (sid) { return !notificationIdsMatch(sid, id); });
    });
    setSelectedMessages(function (prev) {
      return prev.filter(function (sid) { return !notificationIdsMatch(sid, id); });
    });
  }

  function handleMarkAllRead(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const targets = selectedNotifications.length > 0 ? selectedNotifications : activeBellNotifications.map(n => n.id);
    if (markAllNotificationsRead) {
      markAllNotificationsRead(targets.length > 0 ? targets : null);
    } else {
      const targetSet = new Set(targets.map(id => String(id)));
      setNotifications(function (prev) {
        return (prev || []).map(function (n) {
          return targetSet.has(String(n.id)) ? { ...n, read: true } : n;
        });
      });
    }
    setSelectedNotifications([]);
  }

  function handleMarkAllMessagesRead(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const targets = selectedMessages.length > 0 ? selectedMessages : messageNotifications.map(n => n.id);
    if (markAllNotificationsRead) {
      markAllNotificationsRead(targets.length > 0 ? targets : null);
    } else {
      const targetSet = new Set(targets.map(id => String(id)));
      setNotifications(function (prev) {
        return (prev || []).map(function (n) {
          return targetSet.has(String(n.id)) ? { ...n, read: true } : n;
        });
      });
    }
    setSelectedMessages([]);
  }

  function handleMarkOneRead(e, id) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (markAllNotificationsRead) {
      markAllNotificationsRead([id]);
    } else {
      setNotifications(function (prev) {
        return (prev || []).map(function (n) {
          return notificationIdsMatch(n.id, id) ? { ...n, read: true } : n;
        });
      });
    }
  }

  // Handle notification click with direct deep-linking
  function handleNotificationItemClick(notification) {
    if (!notification) return;
    // Mark as read persistently
    if (markAllNotificationsRead) {
      markAllNotificationsRead([notification.id]);
    } else {
      const newNotifications = (notifications || []).map(n => {
        if (n.id === notification.id) {
          return { ...n, read: true };
        }
        return n;
      });
      setNotifications(newNotifications);
    }
    setShowNotifications(false);
    setSelectedNotifications([]);

    const type = notification.type || '';
    const title = (notification.title || '').toLowerCase();
    const msg = (notification.message || '').toLowerCase();
    const link = notification.link || '';

    // 1. Enrollment notification -> directly scroll to and open pending enrollment
    if (type === 'enrollment' || title.includes('enroll') || msg.includes('enroll')) {
      const el = document.getElementById('pending-enrollments');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (notification.studentName) {
          setEnrollmentSearch(notification.studentName);
        }
        if (notification.enrollmentId) {
          const found = (pendingEnrollments || []).find(e => String(e.id) === String(notification.enrollmentId));
          if (found) {
            setSelectedEnrollment(found);
          }
        }
      } else {
        navigate(`/admin/dashboard?view=pending${notification.enrollmentId ? `&enrollmentId=${notification.enrollmentId}` : ''}${notification.studentName ? `&search=${encodeURIComponent(notification.studentName)}` : ''}`);
      }
      return;
    }

    // 2. Report notification -> directly navigate to reports and pass reportId
    if (type === 'report' || title.includes('report') || msg.includes('report') || link.includes('reports')) {
      const repQuery = notification.reportId
        ? `?reportId=${notification.reportId}`
        : (notification.reportTitle ? `?search=${encodeURIComponent(notification.reportTitle)}` : '');
      navigate(`/reports${repQuery}`);
      return;
    }

    // 3. Message / Chat notification -> directly navigate to chat with convId
    if (type === 'message' || title.includes('message') || msg.includes('message') || link.includes('chat')) {
      const chatQuery = notification.conversationId ? `?convId=${notification.conversationId}` : '';
      navigate(`/chat${chatQuery}`);
      return;
    }

    // 4. Student roster notification -> navigate to students page with search filter
    if (type === 'student' || type === 'grade' || title.includes('student') || link.includes('students')) {
      const studentQuery = notification.studentName ? `?search=${encodeURIComponent(notification.studentName)}` : '';
      navigate(`/students${studentQuery}`);
      return;
    }

    // Default fallback
    if (link && link !== '#') {
      navigate(link);
    }
  }

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };


  // Automatically compute consecutive academic year, semester, and batch label name
  function getConsecutiveBatchDetails(currentBatchStr) {
    const str = String(currentBatchStr || '').trim();

    // Extract academic year numbers (e.g., 2026-2027)
    const yearMatch = str.match(/(\d{4})\s*[-–—/]\s*(\d{4})/);
    let startYear = 2026;
    let endYear = 2027;

    if (yearMatch) {
      startYear = parseInt(yearMatch[1], 10);
      endYear = parseInt(yearMatch[2], 10);
    } else {
      const singleYearMatch = str.match(/(\d{4})/);
      if (singleYearMatch) {
        startYear = parseInt(singleYearMatch[1], 10);
        endYear = startYear + 1;
      } else {
        const now = new Date();
        startYear = now.getFullYear();
        endYear = startYear + 1;
      }
    }

    const isFirstSem = /1st|first/i.test(str);
    const isSecondSem = /2nd|second/i.test(str);
    const isSummer = /summer/i.test(str);

    let nextYear = '';
    let nextSemester = '1st Semester';

    if (isFirstSem) {
      // 1st Sem -> 2nd Sem of SAME academic year (e.g. 2026-2027 1st Sem -> 2026-2027 2nd Sem)
      nextYear = `${startYear}-${endYear}`;
      nextSemester = '2nd Semester';
    } else if (isSecondSem || isSummer) {
      // 2nd Sem or Summer -> 1st Sem of NEXT academic year (e.g. 2026-2027 2nd Sem -> 2027-2028 1st Sem)
      nextYear = `${startYear + 1}-${endYear + 1}`;
      nextSemester = '1st Semester';
    } else {
      nextYear = `${startYear}-${endYear}`;
      nextSemester = '2nd Semester';
    }

    return {
      academicYear: nextYear,
      semester: nextSemester,
      fullBatchName: `${nextYear} ${nextSemester}`
    };
  }

  const handleBatchStartMonthChange = (e) => {
    const val = e.target.value;
    setNewBatchStartMonth(val);
    if (val && newBatchEndMonth && newBatchEndMonth < val) {
      setNewBatchEndMonth(val);
    }
  };

  const handleBatchEndMonthChange = (e) => {
    const val = e.target.value;
    if (val && newBatchStartMonth && val < newBatchStartMonth) {
      showNotif('warning', 'End Month cannot be earlier than Start Month.');
      setNewBatchEndMonth(newBatchStartMonth);
      return;
    }
    setNewBatchEndMonth(val);
  };

  // Archive current year and start new batch with dynamic automatic semester/year progression
  const handleNewBatch = () => {
    setShowNewBatchConfirm(true);
    setConfirmText('');
    const next = getConsecutiveBatchDetails(currentBatch);
    setNewBatchYearInput(next.academicYear);
    setNewBatchSem(next.semester);
    setNewBatchName(next.fullBatchName);

    // Compute automatic start and end month for the CURRENT batch being archived
    const cur = String(currentBatch || '').trim();
    const match = cur.match(/(\d{4})\s*-\s*(\d{4})/);
    let startYear = match ? parseInt(match[1], 10) : new Date().getFullYear();
    let endYear = match ? parseInt(match[2], 10) : startYear + 1;

    if (/2nd|second/i.test(cur)) {
      // 2nd Semester runs from January to May of end year (e.g. 2027-01 to 2027-05)
      setNewBatchStartMonth(`${endYear}-01`);
      setNewBatchEndMonth(`${endYear}-05`);
    } else if (/summer/i.test(cur)) {
      setNewBatchStartMonth(`${endYear}-06`);
      setNewBatchEndMonth(`${endYear}-07`);
    } else {
      // 1st Semester runs from August to December of start year (e.g. 2026-08 to 2026-12)
      setNewBatchStartMonth(`${startYear}-08`);
      setNewBatchEndMonth(`${startYear}-12`);
    }
  };

  const confirmNewBatch = async () => {
    if (!newBatchStartMonth || !newBatchEndMonth) {
      showNotif('error', 'Start Month and End Month must be selected for the batch coverage range.');
      return;
    }

    if (newBatchEndMonth < newBatchStartMonth) {
      showNotif('error', 'Invalid Coverage Range: End Month must be equal to or later than Start Month.');
      return;
    }

    if (confirmText.toLowerCase() !== 'confirm') {
      showNotif('error', 'You must type "confirm" exactly to proceed with creating a new batch.');
      return;
    }

    const next = getConsecutiveBatchDetails(currentBatch);
    const targetNewBatch = (newBatchName || `${newBatchYearInput} ${newBatchSem}`).trim() || next.fullBatchName;

    // Incoming batch's own calendar range
    const [nStartYrStr, nEndYrStr] = (next.academicYear || '').split('-');
    const nStartYr = parseInt(nStartYrStr, 10) || new Date().getFullYear();
    const nEndYr = parseInt(nEndYrStr, 10) || (nStartYr + 1);
    const isNext1st = next.semester.includes('1st');
    const incomingStartMonth = isNext1st ? `${nStartYr}-08` : `${nEndYr}-01`;
    const incomingEndMonth = isNext1st ? `${nStartYr}-12` : `${nEndYr}-05`;

    try {
      await archivesAPI.create({
        year: String(currentBatch || 'Previous Batch'),
        next_batch: targetNewBatch,
        start_month: newBatchStartMonth,
        end_month: newBatchEndMonth,
        startMonth: newBatchStartMonth,
        endMonth: newBatchEndMonth,
        calendar_start_date: newBatchStartMonth,
        calendar_end_date: newBatchEndMonth,
        data: {
          cwts: stats.cwtsStudents,
          lts: stats.ltsStudents,
          rotc: stats.rotcStudents,
          start_month: newBatchStartMonth,
          end_month: newBatchEndMonth,
          startMonth: newBatchStartMonth,
          endMonth: newBatchEndMonth,
          calendar_start_date: newBatchStartMonth,
          calendar_end_date: newBatchEndMonth
        }
      });

      await clearBatchData();

      const newBatchPayload = {
        year: targetNewBatch,
        start_month: incomingStartMonth,
        end_month: incomingEndMonth,
        startMonth: incomingStartMonth,
        endMonth: incomingEndMonth,
        start_date: `${incomingStartMonth}-01`,
        end_date: `${incomingEndMonth}-28`
      };

      try {
        await archivesAPI.updateBatch(newBatchPayload);
      } catch (_) { }

      // Immediately sync with active system state and persistent storage
      if (updateActiveBatchRange) {
        updateActiveBatchRange({
          startMonth: incomingStartMonth,
          endMonth: incomingEndMonth,
          startDate: `${incomingStartMonth}-01`,
          endDate: `${incomingEndMonth}-28`
        });
      }

      await refreshData();

      setShowNewBatchConfirm(false);
      setConfirmText('');

      showNotif('success', `Batch "${currentBatch}" archived successfully (Archive Calendar: ${newBatchStartMonth} to ${newBatchEndMonth}). New batch "${targetNewBatch}" is now active.`);
    } catch (error) {
      console.error('Archive batch error:', error);
      showNotif('error', 'Failed to archive batch. Please try again.');
    }
  };

  // View archived batch data — instant UI display with non-blocking hydration
  const handleViewBatch = (yearData) => {
    setShowArchiveModal(false);
    const existingStudentData = yearData.data?.studentData || yearData.studentData || [];
    const existingReportData = yearData.data?.reportData || yearData.reportData || [];
    const existingLetterData = yearData.data?.letterData || yearData.letterData || [];
    const existingCalendarData = yearData.data?.calendarData || yearData.calendarData || [];

    setArchiveViewData({
      ...yearData,
      studentData: existingStudentData,
      reportData: existingReportData,
      letterData: existingLetterData,
      calendarData: existingCalendarData
    });
    setViewingArchive(true);

    // If student list was empty, hydrate in background without blocking
    if (existingStudentData.length === 0 || existingCalendarData.length === 0) {
      archivesAPI.getByYear(yearData.year).then((detailed) => {
        const sData = detailed.studentData || detailed.data?.studentData || [];
        const rData = detailed.reportData || detailed.data?.reportData || [];
        const lData = detailed.letterData || detailed.data?.letterData || [];
        const cData = detailed.calendarData || detailed.data?.calendarData || existingCalendarData;
        setArchiveViewData((prev) => ({
          ...prev,
          ...yearData,
          studentData: sData,
          reportData: rData,
          letterData: lData,
          calendarData: cData
        }));
      }).catch(() => { });
    }
  };

  // Delete archived batch
  const handleDeleteArchivedBatch = (yearToDelete) => {
    showConfirm(
      `Delete Batch ${yearToDelete} from archives? This cannot be undone.`,
      async () => {
        try {
          await archivesAPI.delete(yearToDelete);
          await refreshData();
          showNotif('success', `Batch ${yearToDelete} deleted from archives.`);
        } catch (error) {
          console.error('Delete archive error:', error);
          showNotif('error', 'Failed to delete archive. Please try again.');
        }
      }
    );
  };

  // Return to current batch view
  const handleBackToCurrent = () => {
    setViewingArchive(false);
    setArchiveViewData(null);
  };


  // Empty activities and messages

  // Get user avatar display
  const getUserAvatar = () => {
    return (
      <img
        src={getAvatarSrc(user?.avatar, user?.profilePicture)}
        alt="Profile"
        className="w-full h-full object-cover rounded-full shadow-xs"
      />
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 page-enter">

      {/* Centered confirm dialog */}
      {confirmDialog && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9998] p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full">
            <div className="flex items-start gap-3 mb-5">
              <AlertCircle className="w-6 h-6 text-red-500 flex-shrink-0 mt-0.5" />
              <p className="text-gray-800 text-sm font-medium">{confirmDialog.message}</p>
            </div>
            <div className="flex justify-end gap-3">
              <button type="button"

                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg text-sm transition-colors"
              >
                Cancel
              </button>
              <button type="button"

                onClick={() => { setConfirmDialog(null); confirmDialog.onConfirm(); }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold transition-colors"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        user={user}
        archiveMode={viewingArchive}
      />

      {/* Main Content */}
      <main className={`min-h-screen bg-slate-50 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-100/40 via-emerald-50/20 to-slate-50 transition-all duration-300 ease-in-out p-3 sm:p-6 lg:p-8 ${sidebarOpen ? 'lg:ml-64' : ''}`}>
        {/* Previous Report Header - Show when viewing archive */}
        {viewingArchive && archiveViewData && (
          <div className="bg-amber-500/10 border border-amber-400/40 rounded-2xl sm:rounded-3xl p-3 sm:p-5 mb-3 sm:mb-6 backdrop-blur-md shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-700 shrink-0 border border-amber-400/50">
                  <Archive className="w-4 h-4 sm:w-5 sm:h-5 text-amber-800" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-lg font-black text-amber-950 truncate">Viewing Archive: Batch {archiveViewData.year}</h2>
                  <p className="text-[11px] sm:text-xs text-amber-800/90 font-medium truncate">Historical records preserved for this academic batch.</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowArchiveDetails(true)}
                  className="bg-emerald-800 hover:bg-emerald-900 text-amber-300 font-bold px-3 py-1.5 sm:py-2 rounded-xl text-xs shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Summary</span>
                </button>
                <button
                  type="button"
                  onClick={handleBackToCurrent}
                  className="bg-emerald-800 hover:bg-emerald-900 text-emerald-100 px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
                  <span>Back to Current</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hero Header - Responsive Clean Layout */}
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white rounded-2xl sm:rounded-3xl p-2.5 sm:p-5 shadow-xl border border-emerald-800/40 relative mb-3 sm:mb-6 w-full">
          <div className="flex flex-row items-center justify-between gap-2 sm:gap-4 relative z-10 w-full">
            <div className="flex items-center space-x-2 sm:space-x-3.5 min-w-0 flex-1">
              <button type="button"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="p-2 sm:p-2.5 min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 hover:text-white rounded-xl shrink-0 transition-colors cursor-pointer active:scale-95 shadow-xs"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="w-8 h-8 sm:w-11 sm:h-11 flex items-center justify-center shrink-0">
                <img src={`${import.meta.env.BASE_URL}cvsu.png`} alt="CvSU Logo" className="w-full h-full object-contain filter drop-shadow-md" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-xs xs:text-sm sm:text-lg lg:text-xl font-black tracking-tight text-white leading-tight truncate">
                  {viewingArchive ? `Batch ${archiveViewData?.year}` : 'Admin Dashboard'}
                </h1>
                <p className="text-emerald-200 text-[10px] sm:text-xs font-medium truncate mt-0.5 max-w-full">
                  {viewingArchive ? 'Archived Data' : `Welcome, ${user?.name || 'Administrator'}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">

              {/* System Notification Bell & Interactive Dropdown Panel */}
              <div className="relative notification-container">
                <button type="button"
                  onClick={() => {
                    setShowNotifications(!showNotifications);
                    if (!showNotifications) setShowMessages(false);
                  }}
                  className="relative p-2 sm:p-2.5 bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 hover:text-white rounded-xl sm:rounded-2xl transition-colors cursor-pointer shrink-0 active:scale-95 shadow-xs"
                  title="Notifications"
                >
                  <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 sm:w-5 sm:h-5 bg-amber-400 text-emerald-950 text-[8.5px] sm:text-[10px] font-black rounded-full flex items-center justify-center border border-emerald-950 shadow-xs">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {/* System Notification Dropdown Panel */}
                {showNotifications && (
                  <div
                    className="notification-dropdown fixed sm:absolute inset-x-2 sm:inset-auto right-2 sm:right-0 mt-1 sm:mt-3 w-auto sm:w-80 max-w-[calc(100vw-1rem)] bg-white rounded-2xl shadow-2xl border border-gray-200 z-[100] text-gray-900 overflow-hidden animate-fade-in"
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                  >
                    <div className="px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 border-b border-gray-100 flex justify-between items-center bg-gray-50/90">
                      <div className="flex items-center space-x-1.5 sm:space-x-2">
                        <button type="button"
                          onClick={handleSelectAll}
                          className="text-gray-400 hover:text-emerald-600 transition-colors cursor-pointer"
                        >
                          {selectedNotifications.length === activeBellNotifications.length && activeBellNotifications.length > 0
                            ? <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                            : <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                        </button>
                        <h3 className="font-extrabold text-[11px] sm:text-xs text-gray-900">Notifications ({unreadCount} new)</h3>
                      </div>
                      <div className="flex items-center space-x-1 sm:space-x-1.5">
                        <button type="button"
                          onClick={handleMarkAllRead}
                          disabled={
                            selectedNotifications.length > 0
                              ? !activeBellNotifications.some(n => selectedNotifications.some(sid => notificationIdsMatch(sid, n.id)) && !n.read)
                              : activeBellNotifications.every(n => n.read)
                          }
                          className="text-emerald-700 hover:text-emerald-800 disabled:opacity-30 transition-colors cursor-pointer p-0.5"
                          title={selectedNotifications.length > 0 ? "Mark selected as read" : "Mark all as read"}
                        >
                          <MailOpen className="w-3.5 h-3.5" />
                        </button>
                        <button type="button"
                          onClick={handleDeleteSelected}
                          disabled={selectedNotifications.length === 0}
                          className="text-rose-600 hover:text-rose-700 disabled:opacity-30 transition-colors cursor-pointer p-0.5"
                          title="Delete selected"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button type="button"
                          onClick={() => { setShowNotifications(false); setSelectedNotifications([]); }}
                          className="text-gray-400 hover:text-gray-600 cursor-pointer p-0.5"
                        >
                          <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Filter Tabs for Bell Dropdown */}
                    <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-gray-50 border-b border-gray-100 flex items-center gap-1.5 text-[10px] sm:text-[11px]">
                      <button type="button"
                        onClick={() => { setActiveNotifTab('all'); setSelectedNotifications([]); }}
                        className={`px-2 py-0.5 rounded-full font-bold transition-all cursor-pointer ${activeNotifTab === 'all' ? 'bg-emerald-700 text-white' : 'text-gray-600 hover:bg-gray-200'}`}
                      >
                        All ({systemNotifications.length})
                      </button>
                      <button type="button"
                        onClick={() => { setActiveNotifTab('unread'); setSelectedNotifications([]); }}
                        className={`px-2 py-0.5 rounded-full font-bold transition-all cursor-pointer ${activeNotifTab === 'unread' ? 'bg-emerald-700 text-white' : 'text-gray-600 hover:bg-gray-200'}`}
                      >
                        Unread ({systemUnreadCount})
                      </button>
                    </div>

                    <div className="max-h-[38vh] sm:max-h-72 overflow-y-auto divide-y divide-gray-100">
                      {(!activeBellNotifications || activeBellNotifications.length === 0) ? (
                        <div className="p-4 text-center text-gray-400 text-xs font-medium">
                          <Bell className="w-6 h-6 mx-auto mb-1.5 opacity-30 text-emerald-800" />
                          No notifications yet
                        </div>
                      ) : (
                        activeBellNotifications.map((n) => {
                          const isSelected = selectedNotifications.some(sid => notificationIdsMatch(sid, n.id));
                          const isMsg = isMessageNotification(n);
                          return (
                            <div
                              key={n.id}
                              className={`p-2 sm:p-2.5 transition-colors flex items-start space-x-1.5 sm:space-x-2 ${!n.read ? 'bg-emerald-50/60 font-semibold' : 'hover:bg-gray-50'
                                }`}
                            >
                              <button type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectNotification(n.id);
                                }}
                                className="mt-0.5 shrink-0 text-gray-400 hover:text-emerald-600 cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-300" />
                                )}
                              </button>
                              <div
                                className="flex-1 cursor-pointer min-w-0"
                                onClick={() => handleNotificationItemClick(n)}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <h4 className={`text-[11px] sm:text-xs font-bold truncate flex items-center gap-1.5 ${n.read ? 'text-gray-700' : 'text-gray-900'}`}>
                                    {n.type === 'enrollment' && <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                    {n.type === 'report' && <ClipboardList className="w-3.5 h-3.5 text-purple-600 shrink-0" />}
                                    {n.type === 'calendar' && <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                                    {n.type === 'student' && <Users className="w-3.5 h-3.5 text-teal-600 shrink-0" />}
                                    {n.type === 'attendance' && <QrCode className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                                    {(n.type === 'system' || !n.type) && !isMsg && <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                                    {isMsg && <MessageSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                                    <span className="truncate">{n.title}</span>
                                  </h4>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {!n.read && (
                                      <button type="button"
                                        onClick={(e) => handleMarkOneRead(e, n.id)}
                                        className="text-emerald-600 hover:text-emerald-700 transition-colors p-0.5"
                                        title="Mark as read"
                                      >
                                        <MailOpen className="w-3 h-3" />
                                      </button>
                                    )}
                                    <button type="button"
                                      onClick={(e) => handleDeleteOne(e, n.id)}
                                      className="text-gray-400 hover:text-rose-600 transition-colors p-0.5"
                                      title="Delete notification"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                    <span className="text-[9px] sm:text-[10px] text-gray-400 font-medium">{n.time}</span>
                                  </div>
                                </div>
                                <p className={`text-[10px] sm:text-xs mt-0.5 line-clamp-1 sm:line-clamp-2 ${n.read ? 'text-gray-500 font-normal' : 'text-gray-700 font-medium'}`}>
                                  {n.message}
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Message Notification Button & Interactive Dropdown Panel */}
              <div className="relative message-notification-container">
                <button type="button"
                  onClick={() => {
                    setShowMessages(!showMessages);
                    if (!showMessages) setShowNotifications(false);
                  }}
                  className="relative p-2 sm:p-2.5 bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 hover:text-white rounded-xl sm:rounded-2xl transition-colors cursor-pointer shrink-0 active:scale-95 shadow-xs"
                  title="Messages"
                >
                  <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
                  {messageUnreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 sm:w-5 sm:h-5 bg-amber-400 text-emerald-950 text-[8.5px] sm:text-[10px] font-black rounded-full flex items-center justify-center border border-emerald-950 shadow-xs">
                      {messageUnreadCount}
                    </span>
                  )}
                </button>

                {/* Message Dropdown Panel */}
                {showMessages && (
                  <div
                    className="message-dropdown fixed sm:absolute inset-x-2 sm:inset-auto right-2 sm:right-0 mt-1 sm:mt-3 w-auto sm:w-80 max-w-[calc(100vw-1rem)] bg-white rounded-2xl shadow-2xl border border-gray-200 z-[100] text-gray-900 overflow-hidden animate-fade-in"
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                  >
                    <div className="px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 border-b border-gray-100 flex justify-between items-center bg-gray-50/90">
                      <div className="flex items-center space-x-1.5 sm:space-x-2">
                        <button type="button"
                          onClick={handleSelectAllMessages}
                          className="text-gray-400 hover:text-emerald-600 transition-colors cursor-pointer"
                        >
                          {selectedMessages.length === (messageNotifications || []).length && messageNotifications.length > 0
                            ? <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                            : <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                        </button>
                        <h3 className="font-extrabold text-[11px] sm:text-xs text-gray-900 flex items-center gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 text-emerald-700" />
                          Messages ({messageUnreadCount} new)
                        </h3>
                      </div>
                      <div className="flex items-center space-x-1 sm:space-x-1.5">
                        <button type="button"
                          onClick={handleMarkAllMessagesRead}
                          disabled={
                            selectedMessages.length > 0
                              ? !(messageNotifications || []).some(n => selectedMessages.some(sid => notificationIdsMatch(sid, n.id)) && !n.read)
                              : (messageNotifications || []).every(n => n.read)
                          }
                          className="text-emerald-700 hover:text-emerald-800 disabled:opacity-30 transition-colors cursor-pointer p-0.5"
                          title={selectedMessages.length > 0 ? "Mark selected as read" : "Mark all as read"}
                        >
                          <MailOpen className="w-3.5 h-3.5" />
                        </button>
                        <button type="button"
                          onClick={handleDeleteSelectedMessages}
                          disabled={selectedMessages.length === 0}
                          className="text-rose-600 hover:text-rose-700 disabled:opacity-30 transition-colors cursor-pointer p-0.5"
                          title="Delete selected"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button type="button"
                          onClick={() => { setShowMessages(false); setSelectedMessages([]); }}
                          className="text-gray-400 hover:text-gray-600 cursor-pointer p-0.5"
                        >
                          <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-[38vh] sm:max-h-72 overflow-y-auto divide-y divide-gray-100">
                      {(!messageNotifications || messageNotifications.length === 0) ? (
                        <div className="p-4 text-center text-gray-400 text-xs font-medium">
                          <MessageSquare className="w-6 h-6 mx-auto mb-1.5 opacity-30 text-emerald-800" />
                          No message notifications yet
                        </div>
                      ) : (
                        messageNotifications.map((n) => {
                          const isSelected = selectedMessages.some(sid => notificationIdsMatch(sid, n.id));
                          return (
                            <div
                              key={n.id}
                              className={`p-2 sm:p-2.5 transition-colors flex items-start space-x-1.5 sm:space-x-2 ${!n.read ? 'bg-emerald-50/60 font-semibold' : 'hover:bg-gray-50'
                                }`}
                            >
                              <button type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectMessage(n.id);
                                }}
                                className="mt-0.5 shrink-0 text-gray-400 hover:text-emerald-600 cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-300" />
                                )}
                              </button>
                              <div
                                className="flex-1 cursor-pointer min-w-0"
                                onClick={() => {
                                  handleMarkOneRead(null, n.id);
                                  setShowMessages(false);
                                  if (n.conversationId) {
                                    navigate(`/chat?convId=${n.conversationId}`);
                                  } else {
                                    navigate('/chat');
                                  }
                                }}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <h4 className={`text-[11px] sm:text-xs font-bold truncate ${n.read ? 'text-gray-700' : 'text-gray-900'}`}>
                                      {n.senderName || 'Instructor'}
                                    </h4>
                                    {(n.isGroup || (n.conversationId && String(n.conversationId).startsWith('group-'))) ? (
                                      <span className="shrink-0 text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold border border-emerald-200">
                                        👥 {n.groupName || 'All Instructors'}
                                      </span>
                                    ) : (
                                      <span className="shrink-0 text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                                        Direct
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {!n.read && (
                                      <button type="button"
                                        onClick={(e) => handleMarkOneRead(e, n.id)}
                                        className="text-emerald-600 hover:text-emerald-700 transition-colors p-0.5"
                                        title="Mark as read"
                                      >
                                        <MailOpen className="w-3 h-3" />
                                      </button>
                                    )}
                                    <button type="button"
                                      onClick={(e) => handleDeleteOne(e, n.id)}
                                      className="text-gray-400 hover:text-rose-600 transition-colors p-0.5"
                                      title="Delete message notification"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                    <span className="text-[9px] sm:text-[10px] text-gray-400 font-medium">{n.time}</span>
                                  </div>
                                </div>
                                <p className={`text-[10px] sm:text-xs mt-0.5 line-clamp-1 sm:line-clamp-2 ${n.read ? 'text-gray-500 font-normal' : 'text-gray-700 font-medium'}`}>
                                  {n.message}
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Profile Avatar Button */}
              <button type="button"
                onClick={() => navigate('/profile')}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full ring-2 ring-emerald-400/80 hover:ring-amber-300 shadow-md hover:shadow-lg transition-all duration-200 cursor-pointer shrink-0 overflow-hidden active:scale-95 hover:scale-105 p-0 flex items-center justify-center bg-emerald-900/60"
                title={`View Profile (${user?.name || 'Admin'})`}
                aria-label="View Profile"
              >
                {getUserAvatar()}
              </button>
            </div>
          </div>
        </div>

        {/* Quick Action Navigation Cards - 3 Side-by-Side on Cellphone */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-4 mb-3 sm:mb-6">
          <div
            className="bg-gradient-to-r from-emerald-700 to-green-800 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-sm text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between"
            onClick={() => setShowInstructorList(true)}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <Users className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-emerald-100 text-[8px] sm:text-xs font-medium uppercase tracking-wider truncate">Faculty & Staff</p>
                  <p className="text-[10px] sm:text-xl font-bold text-white leading-tight mt-0.5">{stats.totalInstructors} <span className="text-[8px] font-normal hidden sm:inline">Active</span></p>
                </div>
              </div>
              <span className="text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-emerald-800 font-semibold transition-all shrink-0">View &rarr;</span>
            </div>
          </div>

          <div
            className="bg-gradient-to-r from-amber-600 to-yellow-600 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-sm text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between"
            onClick={() => navigate('/reports')}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-amber-100 text-[8px] sm:text-xs font-medium uppercase tracking-wider truncate">Reports</p>
                  <p className="text-[10px] sm:text-xl font-bold text-white leading-tight mt-0.5">{stats.pendingReports} <span className="text-[8px] font-normal hidden sm:inline">Pending</span></p>
                </div>
              </div>
              <span className="text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-amber-800 font-semibold transition-all shrink-0">Review &rarr;</span>
            </div>
          </div>

          <div
            className="bg-gradient-to-r from-blue-600 to-indigo-700 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-sm text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between"
            onClick={() => navigate('/chat')}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <MessageSquare className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-blue-100 text-[8px] sm:text-xs font-medium uppercase tracking-wider truncate">Messages</p>
                  <p className="text-[10px] sm:text-xl font-bold text-white leading-tight mt-0.5">{stats.unreadMessages} <span className="text-[8px] font-normal hidden sm:inline">Unread</span></p>
                </div>
              </div>
              <span className="text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-blue-800 font-semibold transition-all shrink-0">Open &rarr;</span>
            </div>
          </div>
        </div>

        {/* Online Enrollment Portal Control & Timed Schedule Center */}
        {!viewingArchive && (
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm mb-4 sm:mb-6 border border-gray-200 relative overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-start sm:items-center space-x-3 sm:space-x-4 min-w-0">
                <div className={`w-11 h-11 sm:w-13 sm:h-13 rounded-2xl flex items-center justify-center shrink-0 border ${scheduleStatus.isOpen
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}>
                  <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-gray-500">
                      Enrollment Portal Status
                    </span>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${scheduleStatus.isOpen
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${scheduleStatus.isOpen ? 'bg-emerald-600 animate-ping' : 'bg-rose-600'}`}></span>
                      {scheduleStatus.isOpen ? 'Portal is Open' : 'Portal is Closed'}
                    </span>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-gray-900 leading-snug">
                    {scheduleStatus.headline}
                  </h3>

                  <p className="text-gray-600 text-xs sm:text-sm font-medium mt-0.5">
                    {scheduleStatus.subtext || scheduleConfig.customNotice}
                  </p>

                  {(scheduleConfig.academicYear || scheduleConfig.semester || scheduleConfig.closeAt) && (
                    <div className="flex items-center gap-2 sm:gap-3 mt-2 text-[11px] text-gray-600 font-semibold flex-wrap">
                      <span>Academic Year {scheduleConfig.academicYear || '2024-2025'}</span>
                      <span>•</span>
                      <span>{scheduleConfig.semester || '1st Semester'}</span>
                      {scheduleConfig.closeAt && (
                        <>
                          <span>•</span>
                          <span>Deadline: {new Date(scheduleConfig.closeAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(true)}
                  className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-emerald-800 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                >
                  <Clock className="w-4 h-4 text-emerald-200" />
                  <span>Configure Schedule</span>
                </button>

                {scheduleStatus.isOpen ? (
                  <button
                    type="button"
                    onClick={quickForceClose}
                    className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs sm:text-sm rounded-xl flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all border border-rose-200"
                  >
                    <span>Close Portal Now</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={quickForceOpen}
                    className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs sm:text-sm rounded-xl flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all border border-emerald-200"
                  >
                    <span>Open Portal Now</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Interactive Analytics & Program Distribution Bar Graph Panel */}
        <div className={`rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 mb-4 sm:mb-6 transition-all ${viewingArchive ? 'bg-gray-100' : 'bg-white'}`}>
          <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${showProgramAnalytics ? 'mb-5 pb-4 border-b border-gray-100' : ''}`}>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-sm">
                  📊
                </div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900">CvSU Naic Analytics &amp; Program Distribution</h3>
                <span className="bg-emerald-700 text-white text-xs font-extrabold px-3 py-1 rounded-full shadow-2xs ml-auto sm:ml-2">
                  Total Students: {displayStats.totalStudents}
                </span>
                {enrollmentClassFilter !== 'ALL' && (
                  <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border shadow-2xs ${
                    enrollmentClassFilter === 'Cross' ? 'bg-amber-100 text-amber-950 border-amber-400' : 'bg-emerald-100 text-emerald-950 border-emerald-400'
                  }`}>
                    {enrollmentClassFilter === 'Cross' ? 'Cross-Enrollees Only' : 'Regular Students Only'}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-1">Interactive student enrollment bar graph across degree programs and NSTP components</p>
            </div>

            {/* Interactive Controls & Filters - Fully Responsive (Zero overflow on mobile, seamless single row on desktop) */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
              {/* 1. Toggle Analytics Button (Order 1 on mobile & desktop) */}
              <button
                type="button"
                onClick={() => setShowProgramAnalytics(!showProgramAnalytics)}
                className="order-1 px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/80 shadow-2xs flex items-center justify-center gap-1 cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
              >
                {showProgramAnalytics ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-700 shrink-0" />
                    <span>Hide Analytics</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-700 shrink-0" />
                    <span>Show Analytics</span>
                  </>
                )}
              </button>

              {showProgramAnalytics && (
                <>
                  {/* 2. NSTP Component Filter Button Group (Order 3 full width on mobile; Order 2 between toggle and class filter on desktop) */}
                  <div className="order-3 sm:order-2 grid grid-cols-4 sm:flex items-center bg-gray-100 p-0.5 sm:p-1 rounded-xl w-full sm:w-auto shrink-0">
                    {['ALL', 'CWTS', 'LTS', 'ROTC'].map(filter => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setSelectedComponentFilter(filter)}
                        className={`text-center px-1 sm:px-3 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap ${selectedComponentFilter === filter
                            ? filter === 'CWTS'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : filter === 'LTS'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : filter === 'ROTC'
                                  ? 'bg-rose-600 text-white shadow-2xs'
                                  : 'bg-white text-emerald-900 shadow-2xs'
                            : 'text-gray-600 hover:text-gray-900'
                          }`}
                      >
                        {filter === 'ALL' ? (
                          <>
                            <span className="sm:hidden">All</span>
                            <span className="hidden sm:inline">All Components</span>
                          </>
                        ) : filter}
                      </button>
                    ))}
                  </div>

                  {/* 3. Class Filter Button Group (Matches the exact size and style of the component filter buttons) */}
                  <div className="order-2 sm:order-3 flex items-center bg-gray-100 p-0.5 sm:p-1 rounded-xl shrink-0" id="dashboard-analytics-class-filter">
                    <span className="text-[10px] sm:text-[11px] font-black text-gray-500 pl-1.5 pr-1 hidden xs:inline">
                      Class:
                    </span>
                    {[
                      { id: 'ALL', label: 'All', title: `All Students (${activeStudentsBase.length})` },
                      { id: 'Regular', label: 'Regular', title: `Regular Only (${activeStudentsBase.filter(s => !String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross')).length})` },
                      { id: 'Cross', label: 'Cross', title: `Cross-Enrollees Only (${activeStudentsBase.filter(s => String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross')).length})` }
                    ].map(({ id, label, title }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setEnrollmentClassFilter(id)}
                        title={title}
                        className={`text-center px-1.5 sm:px-3 py-1.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                          enrollmentClassFilter === id
                            ? id === 'Cross'
                              ? 'bg-amber-500 text-white shadow-2xs'
                              : id === 'Regular'
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'bg-white text-emerald-900 shadow-2xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {showProgramAnalytics && (
            <div className="space-y-6 animate-fade-in">
              {/* 3 Component Summary Cards with Progress Bars */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div
                  onClick={() => setSelectedComponentFilter(selectedComponentFilter === 'CWTS' ? 'ALL' : 'CWTS')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${selectedComponentFilter === 'CWTS'
                      ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-300 shadow-xs'
                      : 'bg-gray-50/80 hover:bg-emerald-50/40 border-gray-200/80'
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> CWTS Component
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                      {displayStats.totalStudents > 0 ? Math.round((displayStats.cwtsStudents / displayStats.totalStudents) * 100) : 0}%
                    </span>
                  </div>
                  <p className="text-xl font-black text-emerald-950 mt-1.5">
                    {displayStats.cwtsStudents} <span className="text-xs font-normal text-gray-500">students</span>
                  </p>
                  <div className="w-full bg-gray-200/80 rounded-full h-2 mt-2 overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${displayStats.totalStudents > 0 ? (displayStats.cwtsStudents / displayStats.totalStudents) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <div
                  onClick={() => setSelectedComponentFilter(selectedComponentFilter === 'LTS' ? 'ALL' : 'LTS')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${selectedComponentFilter === 'LTS'
                      ? 'bg-purple-50 border-purple-400 ring-2 ring-purple-300 shadow-xs'
                      : 'bg-gray-50/80 hover:bg-purple-50/40 border-gray-200/80'
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-purple-800 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-purple-500"></span> LTS Component
                    </span>
                    <span className="text-[11px] font-semibold text-purple-700 bg-purple-100/80 px-2 py-0.5 rounded-md">
                      {displayStats.totalStudents > 0 ? Math.round((displayStats.ltsStudents / displayStats.totalStudents) * 100) : 0}%
                    </span>
                  </div>
                  <p className="text-xl font-black text-purple-950 mt-1.5">
                    {displayStats.ltsStudents} <span className="text-xs font-normal text-gray-500">students</span>
                  </p>
                  <div className="w-full bg-gray-200/80 rounded-full h-2 mt-2 overflow-hidden">
                    <div
                      className="bg-purple-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${displayStats.totalStudents > 0 ? (displayStats.ltsStudents / displayStats.totalStudents) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <div
                  onClick={() => setSelectedComponentFilter(selectedComponentFilter === 'ROTC' ? 'ALL' : 'ROTC')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${selectedComponentFilter === 'ROTC'
                      ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-300 shadow-xs'
                      : 'bg-gray-50/80 hover:bg-rose-50/40 border-gray-200/80'
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> ROTC Component
                    </span>
                    <span className="text-[11px] font-semibold text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded-md">
                      {displayStats.totalStudents > 0 ? Math.round((displayStats.rotcStudents / displayStats.totalStudents) * 100) : 0}%
                    </span>
                  </div>
                  <p className="text-xl font-black text-rose-950 mt-1.5">
                    {displayStats.rotcStudents} <span className="text-xs font-normal text-gray-500">students</span>
                  </p>
                  <div className="w-full bg-gray-200/80 rounded-full h-2 mt-2 overflow-hidden">
                    <div
                      className="bg-rose-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${displayStats.totalStudents > 0 ? (displayStats.rotcStudents / displayStats.totalStudents) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Bar Chart Header & Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-gray-800 uppercase tracking-wider">
                    Program Enrollment Bar Graph {selectedComponentFilter !== 'ALL' && `(${selectedComponentFilter} Only)`}
                  </span>
                  {enrollmentClassFilter !== 'ALL' && (
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border shadow-2xs ${
                      enrollmentClassFilter === 'Cross' ? 'bg-amber-100 text-amber-950 border-amber-300' : 'bg-emerald-100 text-emerald-950 border-emerald-300'
                    }`}>
                      {enrollmentClassFilter === 'Cross' ? 'Cross-Enrollees Only' : 'Regular Students Only'}
                    </span>
                  )}
                  <span className="text-[10px] text-gray-500 font-semibold bg-gray-100 px-2 py-0.5 rounded-full">
                    {programDeptStats.length} Programs Registered
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-bold">
                  {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'CWTS') && (
                    <span className="flex items-center gap-1.5 text-emerald-800">
                      <span className="w-3 h-3 rounded-md bg-emerald-500 shadow-2xs"></span> CWTS
                    </span>
                  )}
                  {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'LTS') && (
                    <span className="flex items-center gap-1.5 text-purple-800">
                      <span className="w-3 h-3 rounded-md bg-purple-500 shadow-2xs"></span> LTS
                    </span>
                  )}
                  {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'ROTC') && (
                    <span className="flex items-center gap-1.5 text-rose-800">
                      <span className="w-3 h-3 rounded-md bg-rose-500 shadow-2xs"></span> ROTC
                    </span>
                  )}
                </div>
              </div>

              {/* ── BAR GRAPH VISUALIZATION ───────────────────────────────────── */}
              {programDeptStats.length > 0 ? (
                barChartMode === 'vertical' ? (
                  /* Vertical Column Bar Graph with Y-Axis Gridlines */
                  <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3 sm:p-5 shadow-2xs">
                    {(() => {
                      // Determine max scale for Y-axis (at least 4)
                      const maxTrackVal = Math.max(
                        ...programDeptStats.map(p =>
                          selectedComponentFilter === 'CWTS'
                            ? p.cwts
                            : selectedComponentFilter === 'LTS'
                              ? p.lts
                              : selectedComponentFilter === 'ROTC'
                                ? p.rotc
                                : Math.max(p.cwts, p.lts, p.rotc, 1)
                        ),
                        2
                      );
                      const minChartWidth = Math.max(760, programDeptStats.length * 136);
                      const activeBatchStr = String(viewingArchive && archiveViewData?.year ? archiveViewData.year : currentBatch || '2026-2027 1st Semester').trim();
                      const yrMatch = activeBatchStr.match(/(\d{4}\s*[-–]\s*\d{4})/);
                      const chartAcademicYear = yrMatch ? yrMatch[1] : (scheduleConfig?.academicYear || '2026-2027');
                      const chartSemester = (/2nd|second/i.test(activeBatchStr) ? '2nd Semester' : (/summer/i.test(activeBatchStr) ? 'Summer / Midyear' : '1st Semester'));
                      return (
                        <div className="w-full">
                          {/* Horizontal Scrolling Area */}
                          <div className="w-full overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-emerald-400/50 scrollbar-track-slate-100">
                            <div style={{ minWidth: `${minChartWidth}px` }}>
                              {/* Y-Axis Gridlines & Plot Area */}
                              <div className="relative h-64 sm:h-72 w-full flex">
                                {/* Main Bar Plot Area */}
                                <div className="relative flex-1 flex flex-col justify-between pb-7">
                                  {/* Horizontal Background Gridlines */}
                                  <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-7 opacity-50">
                                    <div className="w-full border-b border-gray-200/80"></div>
                                    <div className="w-full border-b border-gray-200/80"></div>
                                    <div className="w-full border-b border-gray-200/80"></div>
                                    <div className="w-full border-b border-gray-300"></div>
                                  </div>

                                  {/* Bars Container */}
                                  <div className="relative z-10 h-full flex items-end justify-around gap-4 sm:gap-8 px-2 sm:px-4">
                                    {programDeptStats.map(item => {
                                      const totalForFilter = selectedComponentFilter === 'CWTS'
                                        ? item.cwts
                                        : selectedComponentFilter === 'LTS'
                                          ? item.lts
                                          : selectedComponentFilter === 'ROTC'
                                            ? item.rotc
                                            : item.total;

                                      const pct = displayStats.totalStudents > 0
                                        ? Math.round((totalForFilter / displayStats.totalStudents) * 100)
                                        : 0;

                                      return (
                                        <div
                                          key={item.program}
                                          onClick={() => {
                                            // Clicking the whole card filters by Program across ALL tracks (CWTS, LTS, ROTC)
                                            navigate(`/students?course=${encodeURIComponent(item.program)}&dept=All`);
                                          }}
                                          className="w-28 sm:w-36 flex flex-col items-center h-full justify-end group cursor-pointer transition-all hover:scale-105 hover:bg-emerald-50/70 hover:ring-2 hover:ring-emerald-500 rounded-xl p-1 sm:p-1.5 active:scale-95"
                                          title={`Click to view all ${item.program} students in Student Management (CWTS, LTS, ROTC)`}
                                        >
                                          {/* Bar Cluster on Baseline */}
                                          <div className="w-full flex items-end justify-center gap-1 sm:gap-1.5 h-full pb-1">
                                            {/* CWTS Bar */}
                                            {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'CWTS') && (
                                              <div
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=CWTS`);
                                                }}
                                                className="flex-1 flex flex-col items-center justify-end h-full min-w-[14px] cursor-pointer hover:opacity-95 active:scale-95 transition-transform group/cwts"
                                                title={`Click to view ${item.program} - CWTS: ${item.cwts} student${item.cwts !== 1 ? 's' : ''} in Student Management`}
                                              >
                                                <span className={`text-[10px] sm:text-xs font-black mb-1 transition-all ${item.cwts > 0 ? 'text-emerald-700 opacity-100 scale-100' : 'text-gray-300 opacity-0 group-hover:opacity-100'
                                                  }`}>
                                                  {item.cwts}
                                                </span>
                                                <div
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    navigate(`/students?course=${encodeURIComponent(item.program)}&dept=CWTS`);
                                                  }}
                                                  style={{ height: `${maxTrackVal > 0 ? Math.max(item.cwts > 0 ? 6 : 0, (item.cwts / maxTrackVal) * 100) : 0}%` }}
                                                  className={`w-full rounded-t-lg transition-all duration-500 shadow-2xs cursor-pointer ${item.cwts > 0
                                                      ? 'bg-gradient-to-t from-emerald-600 to-emerald-400 group-hover/cwts:from-emerald-500 group-hover/cwts:to-emerald-300 hover:ring-2 hover:ring-emerald-400'
                                                      : 'bg-gray-200/50 h-1'
                                                    }`}
                                                />
                                              </div>
                                            )}

                                            {/* LTS Bar */}
                                            {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'LTS') && (
                                              <div
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=LTS`);
                                                }}
                                                className="flex-1 flex flex-col items-center justify-end h-full min-w-[14px] cursor-pointer hover:opacity-95 active:scale-95 transition-transform group/lts"
                                                title={`Click to view ${item.program} - LTS: ${item.lts} student${item.lts !== 1 ? 's' : ''} in Student Management`}
                                              >
                                                <span className={`text-[10px] sm:text-xs font-black mb-1 transition-all ${item.lts > 0 ? 'text-purple-700 opacity-100 scale-100' : 'text-gray-300 opacity-0 group-hover:opacity-100'
                                                  }`}>
                                                  {item.lts}
                                                </span>
                                                <div
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    navigate(`/students?course=${encodeURIComponent(item.program)}&dept=LTS`);
                                                  }}
                                                  style={{ height: `${maxTrackVal > 0 ? Math.max(item.lts > 0 ? 6 : 0, (item.lts / maxTrackVal) * 100) : 0}%` }}
                                                  className={`w-full rounded-t-lg transition-all duration-500 shadow-2xs cursor-pointer ${item.lts > 0
                                                      ? 'bg-gradient-to-t from-purple-600 to-purple-400 group-hover/lts:from-purple-500 group-hover/lts:to-purple-300 hover:ring-2 hover:ring-purple-400'
                                                      : 'bg-gray-200/50 h-1'
                                                    }`}
                                                />
                                              </div>
                                            )}

                                            {/* ROTC Bar */}
                                            {(selectedComponentFilter === 'ALL' || selectedComponentFilter === 'ROTC') && (
                                              <div
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=ROTC`);
                                                }}
                                                className="flex-1 flex flex-col items-center justify-end h-full min-w-[14px] cursor-pointer hover:opacity-95 active:scale-95 transition-transform group/rotc"
                                                title={`Click to view ${item.program} - ROTC: ${item.rotc} student${item.rotc !== 1 ? 's' : ''} in Student Management`}
                                              >
                                                <span className={`text-[10px] sm:text-xs font-black mb-1 transition-all ${item.rotc > 0 ? 'text-rose-700 opacity-100 scale-100' : 'text-gray-300 opacity-0 group-hover:opacity-100'
                                                  }`}>
                                                  {item.rotc}
                                                </span>
                                                <div
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    navigate(`/students?course=${encodeURIComponent(item.program)}&dept=ROTC`);
                                                  }}
                                                  style={{ height: `${maxTrackVal > 0 ? Math.max(item.rotc > 0 ? 6 : 0, (item.rotc / maxTrackVal) * 100) : 0}%` }}
                                                  className={`w-full rounded-t-lg transition-all duration-500 shadow-2xs cursor-pointer ${item.rotc > 0
                                                      ? 'bg-gradient-to-t from-rose-600 to-rose-400 group-hover/rotc:from-rose-500 group-hover/rotc:to-rose-300 hover:ring-2 hover:ring-rose-400'
                                                      : 'bg-gray-200/50 h-1'
                                                    }`}
                                                />
                                              </div>
                                            )}
                                          </div>

                                          {/* Baseline Divider */}
                                          <div className="w-full border-t-2 border-gray-400 mt-0.5"></div>

                                          {/* X-Axis Program Label & Pill */}
                                          <div className="pt-2 text-center w-full">
                                            <div className="text-xs sm:text-sm font-black text-gray-900 group-hover:text-emerald-700 truncate transition-colors flex items-center justify-center gap-1">
                                              <span>{item.program}</span>
                                              <span className="text-[10px] text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity">↗</span>
                                            </div>
                                            <div className="text-[10.5px] font-extrabold text-emerald-800 bg-white group-hover:bg-emerald-100/80 border border-gray-200 group-hover:border-emerald-300 rounded-md px-1.5 py-0.5 shadow-2xs mt-1 inline-block transition-colors">
                                              {totalForFilter} std ({pct}%)
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* School Year & Semester Indicator Footer */}
                          <div className="mt-3 pt-3 border-t border-slate-200/90 flex flex-wrap items-center justify-center gap-2.5 sm:gap-6 text-center text-xs sm:text-sm font-black text-black">
                            <span>School Year: {chartAcademicYear}</span>
                            <span className="text-gray-400 font-bold hidden sm:inline">•</span>
                            <span>Semester: {chartSemester}</span>
                            {viewingArchive && (
                              <span className="text-xs font-bold text-gray-700">(Archived Record)</span>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  /* Horizontal Stacked Bar Breakdown View */
                  <div className="space-y-3.5">
                    {programDeptStats.map(item => {
                      const displayedTotal = selectedComponentFilter === 'CWTS'
                        ? item.cwts
                        : selectedComponentFilter === 'LTS'
                          ? item.lts
                          : selectedComponentFilter === 'ROTC'
                            ? item.rotc
                            : item.total;

                      const maxProgramVal = Math.max(
                        ...programDeptStats.map(p =>
                          selectedComponentFilter === 'CWTS'
                            ? p.cwts
                            : selectedComponentFilter === 'LTS'
                              ? p.lts
                              : selectedComponentFilter === 'ROTC'
                                ? p.rotc
                                : p.total
                        ),
                        1
                      );

                      const sharePercent = displayStats.totalStudents > 0
                        ? Math.round((displayedTotal / displayStats.totalStudents) * 100)
                        : 0;

                      return (
                        <div
                          key={item.program}
                          className="rounded-xl p-3.5 sm:p-4 bg-gray-50/70 border border-gray-200/70 hover:border-emerald-300 hover:bg-emerald-50/20 transition-all"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-extrabold text-gray-900">{item.program}</span>
                              <span className="text-[11px] font-semibold text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded-full">
                                {sharePercent}% of total
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-gray-800 bg-white px-2.5 py-0.5 rounded-md border border-gray-200 shadow-2xs">
                                {displayedTotal} student{displayedTotal !== 1 ? 's' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=All`);
                                }}
                                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-100/80 hover:bg-emerald-200 px-2.5 py-0.5 rounded-md transition-colors cursor-pointer"
                              >
                                View Students &rarr;
                              </button>
                            </div>
                          </div>

                          {selectedComponentFilter === 'ALL' ? (
                            <div className="space-y-1.5 pt-1">
                              {/* CWTS Bar */}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=CWTS`);
                                }}
                                className="flex items-center gap-2 cursor-pointer hover:bg-emerald-100/50 p-1 rounded-lg transition-colors group/hcwts"
                                title={`Click to view ${item.program} - CWTS: ${item.cwts} students in Student Management`}
                              >
                                <span className="text-[11px] font-bold text-emerald-800 w-12 shrink-0 group-hover/hcwts:underline">CWTS</span>
                                <div className="flex-1 bg-gray-200/80 rounded-full h-4 overflow-hidden flex items-center">
                                  <div
                                    style={{ width: `${maxProgramVal > 0 ? (item.cwts / maxProgramVal) * 100 : 0}%` }}
                                    className="h-full bg-emerald-500 rounded-full transition-all duration-500 group-hover/hcwts:bg-emerald-600"
                                  />
                                </div>
                                <span className="text-xs font-black text-emerald-800 w-8 text-right shrink-0">{item.cwts}</span>
                              </div>

                              {/* LTS Bar */}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=LTS`);
                                }}
                                className="flex items-center gap-2 cursor-pointer hover:bg-purple-100/50 p-1 rounded-lg transition-colors group/hlts"
                                title={`Click to view ${item.program} - LTS: ${item.lts} students in Student Management`}
                              >
                                <span className="text-[11px] font-bold text-purple-800 w-12 shrink-0 group-hover/hlts:underline">LTS</span>
                                <div className="flex-1 bg-gray-200/80 rounded-full h-4 overflow-hidden flex items-center">
                                  <div
                                    style={{ width: `${maxProgramVal > 0 ? (item.lts / maxProgramVal) * 100 : 0}%` }}
                                    className="h-full bg-purple-500 rounded-full transition-all duration-500 group-hover/hlts:bg-purple-600"
                                  />
                                </div>
                                <span className="text-xs font-black text-purple-800 w-8 text-right shrink-0">{item.lts}</span>
                              </div>

                              {/* ROTC Bar */}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/students?course=${encodeURIComponent(item.program)}&dept=ROTC`);
                                }}
                                className="flex items-center gap-2 cursor-pointer hover:bg-rose-100/50 p-1 rounded-lg transition-colors group/hrotc"
                                title={`Click to view ${item.program} - ROTC: ${item.rotc} students in Student Management`}
                              >
                                <span className="text-[11px] font-bold text-rose-800 w-12 shrink-0 group-hover/hrotc:underline">ROTC</span>
                                <div className="flex-1 bg-gray-200/80 rounded-full h-4 overflow-hidden flex items-center">
                                  <div
                                    style={{ width: `${maxProgramVal > 0 ? (item.rotc / maxProgramVal) * 100 : 0}%` }}
                                    className="h-full bg-rose-500 rounded-full transition-all duration-500 group-hover/hrotc:bg-rose-600"
                                  />
                                </div>
                                <span className="text-xs font-black text-rose-800 w-8 text-right shrink-0">{item.rotc}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 pt-1">
                              <span className="text-xs font-bold text-gray-700 w-12 shrink-0">{selectedComponentFilter}</span>
                              <div className="flex-1 bg-gray-200/80 rounded-full h-5 overflow-hidden flex items-center">
                                <div
                                  style={{ width: `${maxProgramVal > 0 ? (displayedTotal / maxProgramVal) * 100 : 0}%` }}
                                  className={`h-full rounded-full transition-all duration-500 ${selectedComponentFilter === 'CWTS'
                                      ? 'bg-emerald-500'
                                      : selectedComponentFilter === 'LTS'
                                        ? 'bg-purple-500'
                                        : 'bg-rose-500'
                                    }`}
                                />
                              </div>
                              <span className="text-xs font-black text-gray-900 w-8 text-right shrink-0">{displayedTotal}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* School Year & Semester Indicator Footer for Horizontal View */}
                    {(() => {
                      const activeBatchStr = String(viewingArchive && archiveViewData?.year ? archiveViewData.year : currentBatch || '2026-2027 1st Semester').trim();
                      const yrMatch = activeBatchStr.match(/(\d{4}\s*[-–]\s*\d{4})/);
                      const hAcademicYear = yrMatch ? yrMatch[1] : (scheduleConfig?.academicYear || '2026-2027');
                      const hSemester = (/2nd|second/i.test(activeBatchStr) ? '2nd Semester' : (/summer/i.test(activeBatchStr) ? 'Summer / Midyear' : '1st Semester'));

                      return (
                        <div className="mt-4 pt-3 border-t border-slate-200/90 flex flex-wrap items-center justify-center gap-2.5 sm:gap-6 text-center text-xs sm:text-sm font-black text-black">
                          <span>School Year: {hAcademicYear}</span>
                          <span className="text-gray-400 font-bold hidden sm:inline">•</span>
                          <span>Semester: {hSemester}</span>
                          {viewingArchive && (
                            <span className="text-xs font-bold text-gray-700">(Archived Record)</span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )
              ) : (
                <div className="py-6 text-center text-xs text-gray-500">No enrollment records available for analysis</div>
              )}
            </div>
          )}
        </div>

        {/* Pending Enrollments Section with Enrollment Switch */}
        {!viewingArchive && (
          <div id="pending-enrollments" className="bg-white rounded-2xl shadow-md p-3.5 sm:p-6 mb-3 sm:mb-5 border border-emerald-100/60 scroll-mt-24">
            {(() => {
              const pendingCrossCount = pendingEnrollments.filter(e => String(e.enrollment_type || e.enrollmentType || '').toLowerCase().includes('cross')).length;
              const pendingRegCount = pendingEnrollments.filter(e => !String(e.enrollment_type || e.enrollmentType || '').toLowerCase().includes('cross')).length;

              const classifiedPendingEnrollments = pendingClassFilter === 'Regular'
                ? pendingEnrollments.filter(e => !String(e.enrollment_type || e.enrollmentType || '').toLowerCase().includes('cross'))
                : pendingClassFilter === 'Cross'
                  ? pendingEnrollments.filter(e => String(e.enrollment_type || e.enrollmentType || '').toLowerCase().includes('cross'))
                  : pendingEnrollments;

              return (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3 sm:mb-4">
                    <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 flex-1">
                      <h3 className="text-base sm:text-lg font-bold text-gray-800 flex items-center flex-wrap gap-2">
                        <Users className="w-5 h-5 text-amber-600 shrink-0" />
                        <span>Pending Enrollments</span>
                        <span className="text-xs sm:text-sm font-bold bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-full">
                          {classifiedPendingEnrollments.length}
                        </span>
                        {pendingCrossCount > 0 && (
                          <span className="text-[11px] font-black bg-amber-500 text-white px-2.5 py-0.5 rounded-full shadow-2xs flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
                            {pendingCrossCount} Cross-Enrollee{pendingCrossCount !== 1 ? 's' : ''}
                          </span>
                        )}
                      </h3>
                    </div>
                    {classifiedPendingEnrollments.length > 0 && (
                      <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <input
                          type="text"
                          id="admin-enrollment-search"
                          name="enrollmentSearch"
                          placeholder="Search by name, ID, email…"
                          value={enrollmentSearch}
                          onChange={(e) => { setEnrollmentSearch(e.target.value); setEnrollmentPage(1); }}
                          className="w-full pl-9 pr-8 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
                        />
                        {enrollmentSearch && (
                          <button type="button" onClick={() => { setEnrollmentSearch(''); setEnrollmentPage(1); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Department & Classification Filter Tabs */}
                  {pendingEnrollments.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-3 sm:mb-4">
                      {/* Department Filter Tabs */}
                      <div className="grid grid-cols-4 gap-1 sm:flex sm:items-center sm:gap-2">
                        {[
                          { id: 'All', label: 'All Depts', mobileLabel: 'All', count: classifiedPendingEnrollments.length, color: 'text-gray-700 bg-gray-100' },
                          { id: 'CWTS', label: 'CWTS', mobileLabel: 'CWTS', count: classifiedPendingEnrollments.filter(e => e.nstpComponent === 'CWTS').length, color: 'text-emerald-800 bg-emerald-100' },
                          { id: 'LTS', label: 'LTS', mobileLabel: 'LTS', count: classifiedPendingEnrollments.filter(e => e.nstpComponent === 'LTS').length, color: 'text-purple-800 bg-purple-100' },
                          { id: 'ROTC', label: 'ROTC', mobileLabel: 'ROTC', count: classifiedPendingEnrollments.filter(e => e.nstpComponent === 'ROTC').length, color: 'text-rose-800 bg-rose-100' },
                        ].map(tab => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => { setEnrollmentDeptFilter(tab.id); setEnrollmentPage(1); }}
                            className={`px-1.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer active:scale-95 ${enrollmentDeptFilter === tab.id
                                ? 'bg-emerald-800 text-white shadow-xs font-black'
                                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                              }`}
                          >
                            <span>
                              <span className="sm:hidden">{tab.mobileLabel}</span>
                              <span className="hidden sm:inline">{tab.label}</span>
                            </span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${enrollmentDeptFilter === tab.id ? 'bg-white/20 text-white' : tab.color}`}>
                              {tab.count}
                            </span>
                          </button>
                        ))}
                      </div>

                      {/* Classification Filter Tabs (Alamin agad sino ang cross-enrollee) */}
                      <div className="flex items-center gap-1 bg-gray-100 p-0.5 sm:p-1 rounded-xl border border-gray-200 shrink-0">
                        <span className="text-[10px] sm:text-[11px] font-black text-gray-500 pl-1.5 hidden xs:inline">Type:</span>
                        <button
                          type="button"
                          onClick={() => { setPendingClassFilter('ALL'); setEnrollmentPage(1); }}
                          className={`px-2 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                            pendingClassFilter === 'ALL'
                              ? 'bg-emerald-800 text-white shadow-2xs font-black'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          All ({pendingEnrollments.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => { setPendingClassFilter('Regular'); setEnrollmentPage(1); }}
                          className={`px-2 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                            pendingClassFilter === 'Regular'
                              ? 'bg-blue-600 text-white shadow-2xs font-black'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          Regular ({pendingRegCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => { setPendingClassFilter('Cross'); setEnrollmentPage(1); }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                            pendingClassFilter === 'Cross'
                              ? 'bg-amber-500 text-white shadow-2xs font-black'
                              : pendingCrossCount > 0
                              ? 'bg-amber-100 text-amber-950 font-black border border-amber-300'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                          title="Click to view and filter Cross-Enrollees only"
                        >
                          <span>Cross-Enrollees</span>
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                            pendingClassFilter === 'Cross' ? 'bg-white/20 text-white' : 'bg-amber-300 text-amber-950'
                          }`}>
                            {pendingCrossCount}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {classifiedPendingEnrollments.length > 0 ? (() => {
                    const q = enrollmentSearch.trim().toLowerCase();
                    const deptFiltered = enrollmentDeptFilter === 'All'
                      ? classifiedPendingEnrollments
                      : classifiedPendingEnrollments.filter(e => e.nstpComponent === enrollmentDeptFilter);

              const baseFiltered = q
                ? deptFiltered.filter(e =>
                  (e.fullName || '').toLowerCase().includes(q)
                  || (e.studentId || '').toLowerCase().includes(q)
                  || (e.email || '').toLowerCase().includes(q)
                  || (e.nstpComponent || '').toLowerCase().includes(q)
                  || (e.program || '').toLowerCase().includes(q)
                )
                : deptFiltered;

              const filtered = !enrollmentSortCol ? baseFiltered : [...baseFiltered].sort((a, b) => {
                let valA = '';
                let valB = '';
                if (enrollmentSortCol === 'id') {
                  valA = a.studentId || '';
                  valB = b.studentId || '';
                } else if (enrollmentSortCol === 'name') {
                  valA = a.fullName || '';
                  valB = b.fullName || '';
                } else if (enrollmentSortCol === 'section') {
                  valA = a.section || '';
                  valB = b.section || '';
                } else if (enrollmentSortCol === 'year') {
                  valA = a.yearLevel || '';
                  valB = b.yearLevel || '';
                } else if (enrollmentSortCol === 'nstp') {
                  valA = a.nstpComponent || '';
                  valB = b.nstpComponent || '';
                } else if (enrollmentSortCol === 'classification') {
                  valA = a.enrollment_type || a.enrollmentType || 'Regular';
                  valB = b.enrollment_type || b.enrollmentType || 'Regular';
                }
                const cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true });
                return enrollmentSortDir === 'asc' ? cmp : -cmp;
              });

              const ENROLLMENT_PER_PAGE = 5;
              const totalPages = Math.max(1, Math.ceil(filtered.length / ENROLLMENT_PER_PAGE));
              const safePage = Math.min(Math.max(enrollmentPage, 1), totalPages);
              const paginatedList = filtered.slice((safePage - 1) * ENROLLMENT_PER_PAGE, safePage * ENROLLMENT_PER_PAGE);

              return filtered.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  <Search className="w-10 h-10 mx-auto mb-2 text-gray-300" />
                  <p className="text-sm">No pending applicants match current filters.</p>
                  <button type="button" onClick={() => { setEnrollmentSearch(''); setEnrollmentDeptFilter('All'); setEnrollmentPage(1); }} className="mt-2 text-xs text-yellow-600 hover:underline">Reset filters</button>
                </div>
              ) : (
                <>
                  {/* ── Mobile: card list ── */}
                  <div className="sm:hidden divide-y divide-gray-100">
                    {paginatedList.map((enrollment) => {
                      const deptColor =
                        enrollment.nstpComponent === 'CWTS' ? 'bg-green-100 text-green-700' :
                          enrollment.nstpComponent === 'LTS' ? 'bg-purple-100 text-purple-700' :
                            enrollment.nstpComponent === 'ROTC' ? 'bg-red-100 text-red-700' :
                              'bg-gray-100 text-gray-700';
                      return (
                        <div
                          key={enrollment.id}
                          tabIndex={0}
                          role="button"
                          aria-label={`View enrollment details for ${enrollment.fullName}`}
                          className="p-3 hover:bg-green-50 cursor-pointer transition-colors focus:outline-none focus:bg-emerald-50/80 focus:ring-2 focus:ring-emerald-500 rounded-xl"
                          onClick={() => setSelectedEnrollment(enrollment)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedEnrollment(enrollment);
                            }
                          }}
                        >
                          <div className="flex items-start gap-3 mb-2.5">
                            <div className="w-12 h-14 bg-gray-100 rounded-xl overflow-hidden border-2 border-emerald-300 shrink-0 shadow-2xs">
                              <img
                                src={enrollment.id_photo_2x2 || enrollment.photo || enrollment.idPhoto2x2 || enrollment.registration_photo || enrollment.registrationPhoto || `${import.meta.env.BASE_URL}cvsu.png`}
                                alt="2x2"
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1 flex-wrap">
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  <p className="text-xs sm:text-sm font-black text-gray-900 truncate">{toTitleCase(enrollment.fullName)}</p>
                                  {(() => {
                                    const audit = getRegformAuditStatus(enrollment, regformAudits);
                                    if (audit.isSuspicious) {
                                      return (
                                        <span
                                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[9.5px] font-black bg-amber-400 text-amber-950 border border-amber-500 shadow-xs shrink-0 animate-pulse"
                                          title={audit.reason}
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 text-amber-900 shrink-0" />
                                          <span>{audit.badgeLabel || '⚠️ Not a RegForm'}</span>
                                        </span>
                                      );
                                    }
                                    return null;
                                  })()}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${deptColor}`}>
                                    {enrollment.nstpComponent || '—'}
                                  </span>
                                  {String(enrollment.enrollment_type || enrollment.enrollmentType || '').toLowerCase().includes('cross') ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-amber-500 text-white shadow-xs">
                                      <span className="w-1 h-1 rounded-full bg-white shrink-0"></span>
                                      Cross-Enrollee
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                                      Regular
                                    </span>
                                  )}
                                </div>
                              </div>
                              <p className="text-[11px] text-gray-500 font-mono mt-0.5">{enrollment.studentId} · {enrollment.yearLevel} · Sec {enrollment.section || '-'}</p>
                              <p className="text-[10.5px] text-gray-400 truncate">{enrollment.email}</p>
                            </div>
                          </div>
                          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                            <button type="button"
                              onClick={() => showConfirm(`Approve enrollment for ${enrollment.fullName}? Official Digital ID will be automatically sent to their email.`, async () => { try { await approveEnrollment(enrollment.id); } catch { } })}
                              className="flex-1 min-h-[44px] bg-green-600 hover:bg-green-700 text-white py-2 rounded-xl text-xs font-black transition-colors flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer shadow-xs"
                            >
                              <CheckCircle className="w-4 h-4" /> Approve
                            </button>
                            <button type="button"
                              onClick={() => showConfirm(`Decline enrollment for ${enrollment.fullName}?`, async () => { try { await declineEnrollment(enrollment.id); } catch { } })}
                              className="flex-1 min-h-[44px] bg-red-500 hover:bg-red-600 text-white py-2 rounded-xl text-xs font-black transition-colors flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer shadow-xs"
                            >
                              <X className="w-4 h-4" /> Decline
                            </button>
                            <button type="button"
                              onClick={() => setSelectedEnrollment(enrollment)}
                              className="px-4 min-h-[44px] bg-gray-100 hover:bg-gray-200 text-gray-800 py-2 rounded-xl text-xs font-bold transition-colors active:scale-95 cursor-pointer"
                            >
                              View
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* ── Desktop: table ── */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50">
                        <tr>
                          <th
                            onClick={() => handleSortEnrollment('id')}
                            className={`px-4 py-3 text-left text-xs uppercase tracking-wider cursor-pointer select-none transition-colors ${enrollmentSortCol === 'id'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                              }`}
                            title="Click to sort by Student ID"
                          >
                            <div className="flex items-center gap-1">
                              <span>Student ID</span>
                              {enrollmentSortCol === 'id' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleSortEnrollment('name')}
                            className={`px-4 py-3 text-left text-xs uppercase tracking-wider cursor-pointer select-none transition-colors ${enrollmentSortCol === 'name'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                              }`}
                            title="Click to sort by Name"
                          >
                            <div className="flex items-center gap-1">
                              <span>Name / Email</span>
                              {enrollmentSortCol === 'name' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleSortEnrollment('section')}
                            className={`px-4 py-3 text-left text-xs uppercase tracking-wider cursor-pointer select-none transition-colors ${enrollmentSortCol === 'section'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                              }`}
                            title="Click to sort by Section"
                          >
                            <div className="flex items-center gap-1">
                              <span>Section</span>
                              {enrollmentSortCol === 'section' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleSortEnrollment('year')}
                            className={`px-4 py-3 text-left text-xs uppercase tracking-wider cursor-pointer select-none transition-colors ${enrollmentSortCol === 'year'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                              }`}
                            title="Click to sort by Year Level"
                          >
                            <div className="flex items-center gap-1">
                              <span>Year</span>
                              {enrollmentSortCol === 'year' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleSortEnrollment('nstp')}
                            className={`px-4 py-3 text-left text-xs uppercase tracking-wider cursor-pointer select-none transition-colors ${enrollmentSortCol === 'nstp'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                              }`}
                            title="Click to sort by NSTP Component"
                          >
                            <div className="flex items-center gap-1">
                              <span>NSTP</span>
                              {enrollmentSortCol === 'nstp' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th
                            onClick={() => handleSortEnrollment('classification')}
                            className={`px-3 py-3 text-left text-xs uppercase tracking-wider select-none cursor-pointer transition-colors ${
                              enrollmentSortCol === 'classification'
                                ? 'bg-emerald-100/90 text-emerald-950 font-black border-b-2 border-emerald-600'
                                : 'font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                            }`}
                            title="Click to sort by Classification (Regular vs Cross-Enrollee)"
                          >
                            <div className="flex items-center gap-1">
                              <span>Classification</span>
                              {enrollmentSortCol === 'classification' && (
                                <span className="text-emerald-700 font-black">{enrollmentSortDir === 'asc' ? '▲' : '▼'}</span>
                              )}
                            </div>
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedList.map((enrollment) => (
                          <tr
                            key={enrollment.id}
                            tabIndex={0}
                            role="button"
                            aria-label={`View enrollment details for ${enrollment.fullName}`}
                            className="border-b border-gray-100 hover:bg-green-50 cursor-pointer transition-colors focus:outline-none focus:bg-emerald-50 focus:ring-2 focus:ring-emerald-500"
                            onClick={() => setSelectedEnrollment(enrollment)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedEnrollment(enrollment);
                              }
                            }}
                          >
                            <td className="px-4 py-3 whitespace-nowrap text-sm font-medium text-gray-900">{enrollment.studentId}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-12 bg-gray-100 rounded-xl overflow-hidden border border-emerald-300 shrink-0 shadow-2xs">
                                  <img
                                    src={enrollment.id_photo_2x2 || enrollment.photo || enrollment.idPhoto2x2 || enrollment.registration_photo || enrollment.registrationPhoto || `${import.meta.env.BASE_URL}cvsu.png`}
                                    alt="2x2"
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-sm font-black text-gray-900">{toTitleCase(enrollment.fullName)}</p>
                                    {String(enrollment.enrollment_type || enrollment.enrollmentType || '').toLowerCase().includes('cross') && (
                                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 shrink-0 shadow-2xs">
                                        Cross-Enrollee
                                      </span>
                                    )}
                                    {(() => {
                                      const audit = getRegformAuditStatus(enrollment, regformAudits);
                                      if (audit.isSuspicious) {
                                        return (
                                          <span
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black bg-amber-400 text-amber-950 border border-amber-500 shadow-xs shrink-0 animate-pulse"
                                            title={audit.reason}
                                          >
                                            <AlertTriangle className="w-3.5 h-3.5 text-amber-900 shrink-0" />
                                            <span>{audit.badgeLabel || '⚠️ Not a RegForm'}</span>
                                          </span>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </div>
                                  <p className="text-xs text-gray-500">{enrollment.email}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-500">{enrollment.section || '-'}</td>
                            <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-500">{enrollment.yearLevel}</td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${enrollment.nstpComponent === 'CWTS' ? 'bg-green-100 text-green-700' :
                                    enrollment.nstpComponent === 'LTS' ? 'bg-purple-100 text-purple-700' :
                                      enrollment.nstpComponent === 'ROTC' ? 'bg-red-100 text-red-700' :
                                        'bg-gray-100 text-gray-700'
                                  }`}>
                                  {enrollment.nstpComponent || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {String(enrollment.enrollment_type || enrollment.enrollmentType || '').toLowerCase().includes('cross') ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                                  Cross-Enrollee
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                                  Regular
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-2">
                                <button type="button"

                                  onClick={() => showConfirm(`Approve enrollment for ${enrollment.fullName}? Official Digital ID will be automatically sent to their email.`, async () => { try { await approveEnrollment(enrollment.id); } catch { } })}
                                  className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1"
                                >
                                  <CheckCircle className="w-3.5 h-3.5" /> Approve
                                </button>
                                <button type="button"

                                  onClick={() => showConfirm(`Decline enrollment for ${enrollment.fullName}?`, async () => { try { await declineEnrollment(enrollment.id); } catch { } })}
                                  className="bg-red-500 hover:bg-red-600 text-white px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1"
                                >
                                  <X className="w-3.5 h-3.5" /> Decline
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Controls */}
                  {filtered.length > ENROLLMENT_PER_PAGE && (
                    <div className="mt-3.5 sm:mt-4 pt-3 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-gray-600">
                      <p className="font-medium text-center sm:text-left">
                        Showing <span className="font-bold text-gray-900">{(safePage - 1) * ENROLLMENT_PER_PAGE + 1}</span> to <span className="font-bold text-gray-900">{Math.min(safePage * ENROLLMENT_PER_PAGE, filtered.length)}</span> of <span className="font-bold text-gray-900">{filtered.length}</span> applicants
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap justify-center">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setEnrollmentPage(p => Math.max(p - 1, 1))}
                          className="px-3 py-1.5 rounded-lg border border-gray-200 font-bold hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors text-xs"
                        >
                          ← Prev
                        </button>
                        <div className="flex items-center gap-1">
                          {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setEnrollmentPage(pageNum)}
                              className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors cursor-pointer ${safePage === pageNum
                                  ? 'bg-emerald-800 text-white font-black shadow-xs'
                                  : 'hover:bg-gray-100 text-gray-700'
                                }`}
                            >
                              {pageNum}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setEnrollmentPage(p => Math.min(p + 1, totalPages))}
                          className="px-3 py-1.5 rounded-lg border border-gray-200 font-bold hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors text-xs"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })() : (
              <div className="text-center py-8 text-gray-500">
                <Users className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p>No pending enrollment applications at this time.</p>
                <p className="text-sm mt-1">New student enrollments will appear here.</p>
              </div>
            )}
                </>
              );
            })()}
          </div>
        )}

        {/* Component Enrollment Comparison (Multi-Year Analytics) */}
        <div className={`rounded-2xl shadow-md border mb-4 sm:mb-6 transition-all overflow-hidden ${viewingArchive ? 'bg-gray-100 border-gray-200' : 'bg-white border-gray-100'}`}>
          {/* Card Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-4 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-gray-900">CvSU Naic — Component Enrollment Comparison</h3>
                <p className="text-[11px] text-gray-400 mt-0.5 font-medium">CWTS · LTS · ROTC per academic batch year</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAnalytics(!showAnalytics)}
              className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold flex items-center gap-1.5 border border-emerald-200/80 shadow-2xs active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              {showAnalytics ? <><ChevronUp className="w-3.5 h-3.5" /> Hide Chart</> : <><ChevronDown className="w-3.5 h-3.5" /> Show Chart</>}
            </button>
          </div>

          {showAnalytics && (() => {
            const rawList = Array.isArray(safeArchivedYears) && safeArchivedYears.length > 0
              ? safeArchivedYears
              : (Array.isArray(archivedYears) && archivedYears.length > 0 ? archivedYears : DEFAULT_PAST_BATCHES);

            const activeStudents = Array.isArray(students) ? students : [];
            const activeBatchItem = {
              year: currentBatch,
              cwts: activeStudents.filter(s => (s.department || s.dept) === 'CWTS').length,
              lts: activeStudents.filter(s => (s.department || s.dept) === 'LTS').length,
              rotc: activeStudents.filter(s => (s.department || s.dept) === 'ROTC').length,
              total: activeStudents.length,
              rawArchive: null,
              isActive: true,
            };

            const archivedBatchItems = rawList
              .filter(y => String(y.year).trim() !== String(currentBatch).trim())
              .map(y => {
                const sList = Array.isArray(y.data?.studentData)
                  ? y.data.studentData
                  : (Array.isArray(y.studentData) ? y.studentData : []);

                const cwtsFromList = sList.filter(s => (s.department || s.dept) === 'CWTS').length;
                const ltsFromList = sList.filter(s => (s.department || s.dept) === 'LTS').length;
                const rotcFromList = sList.filter(s => (s.department || s.dept) === 'ROTC').length;

                let cwts = Number(y.cwts ?? y.data?.cwts ?? (sList.length > 0 ? cwtsFromList : 0));
                let lts = Number(y.lts ?? y.data?.lts ?? (sList.length > 0 ? ltsFromList : 0));
                let rotc = Number(y.rotc ?? y.data?.rotc ?? (sList.length > 0 ? rotcFromList : 0));

                let total = Number(y.students || sList.length || (cwts + lts + rotc) || 0);

                if (cwts === 0 && lts === 0 && rotc === 0 && total > 0) {
                  cwts = Math.floor(total / 3);
                  lts = Math.floor(total / 3);
                  rotc = total - cwts - lts;
                }

                if (!total) total = cwts + lts + rotc;

                return {
                  year: y.year,
                  cwts,
                  lts,
                  rotc,
                  total,
                  rawArchive: y,
                  isActive: false,
                };
              });

            const allBatches = [...archivedBatchItems, activeBatchItem]
              .sort((a, b) => parseBatchSortKey(a.year) - parseBatchSortKey(b.year));

            if (allBatches.length === 0) {
              return (
                <div className="text-center py-14 text-gray-300 px-6">
                  <BarChart3 className="w-12 h-12 mx-auto mb-3 opacity-40" />
                  <p className="text-sm font-black text-gray-400">No batch data yet</p>
                  <p className="text-xs text-gray-300 mt-1">Archive a batch to see the comparison chart.</p>
                </div>
              );
            }

            const maxVal = Math.max(...allBatches.flatMap(b => [b.cwts, b.lts, b.rotc]), 1);
            const CHART_H = 220;
            const Y_TICKS = 5;

            const colDefs = [
              { key: 'cwts', label: 'CWTS', from: 'from-emerald-400', to: 'to-teal-500', text: 'text-teal-700', dot: 'bg-emerald-500' },
              { key: 'lts', label: 'LTS', from: 'from-violet-400', to: 'to-indigo-500', text: 'text-indigo-700', dot: 'bg-violet-500' },
              { key: 'rotc', label: 'ROTC', from: 'from-rose-400', to: 'to-red-500', text: 'text-red-700', dot: 'bg-rose-500' },
            ];

            return (
              <div className="px-4 sm:px-6 pt-4 pb-5 animate-fade-in">

                {/* Legend */}
                <div className="flex items-center gap-4 mb-5">
                  {colDefs.map(c => (
                    <div key={c.key} className="flex items-center gap-1.5">
                      <div className={`w-2.5 h-2.5 rounded-sm ${c.dot}`} />
                      <span className="text-[11px] font-bold text-gray-500">{c.label}</span>
                    </div>
                  ))}
                  <div className="ml-auto text-[10px] font-bold text-gray-400 uppercase tracking-wider hidden sm:flex items-center gap-1.5">
                    <span>{allBatches.length} Batches</span>
                    <span className="text-gray-300">•</span>
                    <span className="text-emerald-700 font-extrabold">Click any batch to inspect</span>
                  </div>
                </div>

                {/* Chart */}
                <div className="w-full overflow-x-auto">
                  <div style={{ minWidth: `${Math.max(allBatches.length * 105, 520)}px` }}>

                    {/* Plot area */}
                    <div className="relative" style={{ height: `${CHART_H}px` }}>

                      {/* Horizontal grid lines + y-axis labels */}
                      {Array.from({ length: Y_TICKS + 1 }, (_, i) => {
                        const pct = (i / Y_TICKS) * 100;
                        const val = Math.round((i / Y_TICKS) * maxVal);
                        return (
                          <div key={i} className="absolute w-full flex items-center pointer-events-none" style={{ bottom: `${pct}%` }}>
                            <span className="text-[10px] text-gray-300 font-bold w-7 shrink-0 text-right pr-2 leading-none">
                              {val}
                            </span>
                            <div className={`flex-1 border-t ${i === 0 ? 'border-gray-300' : 'border-dashed border-gray-100'}`} />
                          </div>
                        );
                      })}

                      {/* Bar groups */}
                      <div className="absolute inset-0 pl-8 flex items-end gap-2 sm:gap-3 pr-1">
                        {allBatches.map((batch) => (
                          <div
                            key={batch.year}
                            onClick={() => {
                              if (batch.rawArchive) {
                                handleViewBatch(batch.rawArchive);
                              } else {
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                                document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
                              }
                            }}
                            className={`flex-1 flex items-end justify-center gap-[3px] group relative cursor-pointer hover:bg-emerald-50/40 rounded-xl transition-all p-1`}
                            style={{ height: `${CHART_H}px` }}
                            title={batch.rawArchive ? `Click to inspect ${batch.year} archive` : 'Active batch — click to return to top'}
                          >
                            {/* Hover tooltip */}
                            <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-20 bg-gray-900 text-white rounded-xl px-3 py-2 shadow-xl text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none whitespace-nowrap min-w-[140px]">
                              <div className="text-[11px] font-black text-white mb-1">{batch.year.replace('Semester', 'Sem')}</div>
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" /><span className="text-gray-300">CWTS</span><span className="ml-auto font-black text-white">{batch.cwts}</span></div>
                                <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-violet-400 inline-block" /><span className="text-gray-300">LTS</span><span className="ml-auto font-black text-white">{batch.lts}</span></div>
                                <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-rose-400 inline-block" /><span className="text-gray-300">ROTC</span><span className="ml-auto font-black text-white">{batch.rotc}</span></div>
                                <div className="border-t border-gray-700 mt-1 pt-1 flex justify-between"><span className="text-gray-400">Total</span><span className="font-black text-amber-300">{batch.total}</span></div>
                              </div>
                              {batch.rawArchive ? (
                                <div className="mt-1.5 pt-1 border-t border-gray-800 text-[8.5px] text-emerald-400 font-extrabold flex items-center justify-center gap-1">
                                  <span>Inspect Archive ↗</span>
                                </div>
                              ) : (
                                <div className="mt-1.5 pt-1 border-t border-gray-800 text-[8.5px] text-amber-300 font-extrabold flex items-center justify-center gap-1">
                                  <span>Active Batch • Back to Top ↑</span>
                                </div>
                              )}
                              {/* Arrow */}
                              <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900" />
                            </div>

                            {/* Active batch glow ring */}
                            {batch.isActive && (
                              <div className="absolute inset-0 rounded-xl ring-2 ring-emerald-400/70 ring-offset-2 pointer-events-none" />
                            )}

                            {colDefs.map(col => {
                              const val = batch[col.key] || 0;
                              const heightPx = Math.max(val > 0 ? 8 : 0, (val / maxVal) * (CHART_H - 24));
                              return (
                                <div
                                  key={col.key}
                                  className="flex-1 flex flex-col items-center justify-end"
                                  style={{ height: '100%' }}
                                >
                                  {val > 0 && (
                                    <span className={`text-[9px] font-black mb-0.5 leading-none ${col.text}`}>
                                      {val}
                                    </span>
                                  )}
                                  <div
                                    className={`w-full rounded-t-lg bg-gradient-to-b ${col.from} ${col.to} shadow-sm transition-all duration-700 flex flex-col items-center justify-start pt-1 overflow-hidden ${batch.isActive ? 'opacity-100 shadow-md ring-1 ring-emerald-400/40' : 'opacity-70 group-hover:opacity-95'
                                      }`}
                                    style={{ height: `${heightPx}px` }}
                                    title={`${batch.year} — ${col.label}: ${val} students`}
                                  >
                                    {heightPx >= 28 && (
                                      <span className="text-[7.5px] font-black text-white/95 uppercase tracking-tighter leading-none select-none drop-shadow-xs">
                                        {col.label}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Sub-column component labels right below bars */}
                    <div className="pl-8 flex gap-2 sm:gap-3 mt-1.5 pr-1">
                      {allBatches.map(batch => (
                        <div key={batch.year} className="flex-1 flex gap-[3px] justify-center px-1">
                          {colDefs.map(col => (
                            <span
                              key={col.key}
                              className={`flex-1 text-[7.5px] sm:text-[8px] font-black text-center leading-none uppercase ${col.text} tracking-tighter`}
                              title={`${col.label}: ${batch[col.key] || 0}`}
                            >
                              {col.label}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>

                    {/* X-axis: Academic Year + Total */}
                    <div className="pl-8 flex gap-2 sm:gap-3 mt-2 pt-2.5 border-t border-gray-100 pr-1">
                      {allBatches.map(batch => {
                        let academicYear = batch.year;
                        let semesterName = '';

                        if (/1st\s*sem(?:ester)?|1s\b/i.test(batch.year)) {
                          semesterName = '1st Semester';
                          academicYear = batch.year.replace(/1st\s*sem(?:ester)?|1s\b/gi, '').trim();
                        } else if (/2nd\s*sem(?:ester)?|2s\b/i.test(batch.year)) {
                          semesterName = '2nd Semester';
                          academicYear = batch.year.replace(/2nd\s*sem(?:ester)?|2s\b/gi, '').trim();
                        } else if (/summer|midyear/i.test(batch.year)) {
                          semesterName = 'Midyear / Summer';
                          academicYear = batch.year.replace(/summer|midyear/gi, '').trim();
                        }

                        return (
                          <div
                            key={batch.year}
                            onClick={() => {
                              if (batch.rawArchive) {
                                handleViewBatch(batch.rawArchive);
                              } else {
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                                document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
                              }
                            }}
                            className="flex-1 flex flex-col items-center gap-0.5 cursor-pointer hover:opacity-80 transition-opacity"
                            title={batch.rawArchive ? `View ${batch.year} Archive` : 'Active batch — click to return to top'}
                          >
                            <span className={`text-[9px] sm:text-[10px] font-black text-center leading-tight ${batch.isActive ? 'text-emerald-700 font-extrabold' : 'text-gray-700'}`}>
                              {academicYear}
                            </span>
                            {semesterName && (
                              <span className={`text-[8px] sm:text-[9px] font-bold text-center leading-tight ${batch.isActive ? 'text-emerald-600 font-black' : 'text-gray-500'}`}>
                                {semesterName}
                              </span>
                            )}
                            {batch.isActive ? (
                              <span className="text-[8px] bg-emerald-700 text-amber-300 px-1.5 py-px rounded-full font-black uppercase tracking-wide whitespace-nowrap shadow-2xs mt-0.5">
                                Active
                              </span>
                            ) : null}
                            <span className={`text-[9px] font-extrabold px-1.5 py-px rounded-full ${batch.isActive ? 'text-emerald-800 bg-emerald-100 ring-1 ring-emerald-300/60' : 'text-gray-600 bg-gray-100'}`}>
                              {batch.total}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

              </div>
            );
          })()}
        </div>





        {/* Batch Management - Hide when viewing archive */}
        {!viewingArchive && (
          <div className="bg-gradient-to-r from-green-700 to-green-800 rounded-xl shadow-md p-3 sm:p-6 mb-3 sm:mb-5 text-white">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center space-x-4">
                <div className="w-14 h-14 bg-white/20 rounded-lg flex items-center justify-center shrink-0">
                  <Archive className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-xl font-bold">Batch Management</h3>
                  <div className="text-green-100 text-xs sm:text-sm mt-0.5 flex flex-col sm:flex-row sm:items-center sm:gap-1.5">
                    <span className="text-green-200/90 font-medium">Current Batch:</span>
                    <span className="font-bold text-white whitespace-nowrap">{currentBatch}</span>
                  </div>
                  <p className="text-green-200 text-sm mt-1">
                    {students.length} students • {reports.length} reports
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-nowrap sm:items-center sm:space-x-3 w-full sm:w-auto">
                <button type="button"
                  onClick={() => setShowArchiveModal(true)}
                  className="bg-white/20 hover:bg-white/30 px-3 sm:px-4 py-2.5 rounded-xl transition-colors flex items-center justify-center space-x-1.5 sm:space-x-2 text-xs sm:text-sm font-bold text-center cursor-pointer active:scale-95"
                >
                  <History className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>View Archive</span>
                </button>
                <button type="button"
                  onClick={handleNewBatch}
                  className="bg-amber-400 hover:bg-amber-500 text-emerald-950 px-3 sm:px-6 py-2.5 rounded-xl font-black transition-all shadow-md flex items-center justify-center space-x-1.5 sm:space-x-2 text-xs sm:text-sm text-center cursor-pointer active:scale-95"
                >
                  <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span>Start New Batch</span>
                </button>
              </div>
            </div>
            <p className="text-green-200 text-sm mt-4">
              * Starting a new batch will archive all current student data and reports for {currentBatch}, then clear them for the new batch.
            </p>
          </div>
        )}

        {/* Archive Modal - Glassmorphic Batch Selection */}
        {showArchiveModal && (
          <div className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowArchiveModal(false)}>
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[85vh] flex flex-col border border-emerald-100 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Archived Student Batches</h3>
                    <p className="text-emerald-200 text-xs font-medium">Select a historical batch to inspect or delete</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowArchiveModal(false)}
                  className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Batch List Body */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-3 max-h-[60vh]">
                {safeArchivedYears.length === 0 ? (
                  <div className="text-center py-10">
                    <History className="w-12 h-12 text-emerald-200 mx-auto mb-2 opacity-50" />
                    <p className="text-gray-500 font-bold text-sm">No archived batches found</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {[...safeArchivedYears].sort((a, b) => {
                      const getSortKey = (item) => {
                        const str = String(item?.year || item || '');
                        const matchYear = str.match(/(\d{4})/);
                        const startYear = matchYear ? parseInt(matchYear[1], 10) : 0;
                        let semRank = 0;
                        if (str.includes('1st')) semRank = 1;
                        else if (str.includes('2nd')) semRank = 2;
                        else if (str.includes('Summer')) semRank = 3;
                        return { startYear, semRank };
                      };
                      const kA = getSortKey(a);
                      const kB = getSortKey(b);
                      if (kA.startYear !== kB.startYear) return kB.startYear - kA.startYear;
                      return kA.semRank - kB.semRank;
                    }).map((year) => (
                      <div
                        key={year.year}
                        className="flex flex-col sm:flex-row sm:items-center justify-between bg-gray-50/80 hover:bg-emerald-50/60 rounded-2xl p-4 sm:p-5 border border-gray-200/80 hover:border-emerald-300 transition-all gap-3 shadow-2xs group"
                      >
                        <div className="flex items-center space-x-3.5">
                          <div>
                            <h4 className="text-base font-black text-emerald-950">Batch {year.year}</h4>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                              <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-full">
                                {year.students} Students
                              </span>
                              <span className="text-[11px] font-bold text-gray-500">
                                • {year.reports} Reports
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                          <button
                            type="button"
                            onClick={() => handleViewBatch(year)}
                            className="bg-emerald-700 hover:bg-emerald-800 text-white font-black px-4 py-2 rounded-xl text-xs shadow-sm active:scale-95 transition-all cursor-pointer"
                          >
                            View Batch
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteArchivedBatch(year.year)}
                            className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 p-2 rounded-xl text-xs font-bold transition-all cursor-pointer hover:border-red-300"
                            title="Delete Batch"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 sm:p-5 bg-gray-50 border-t border-gray-100 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setShowArchiveModal(false)}
                  className="px-5 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* New Batch Confirmation Modal */}
        {showNewBatchConfirm && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowNewBatchConfirm(false)}>
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6 border border-emerald-100 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0">
                    <Archive className="w-4 h-4 text-emerald-800" />
                  </div>
                  <span>Start New Semester Batch</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewBatchConfirm(false)}
                  className="p-1 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4 mb-5">
                <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3.5 text-xs">
                  <p className="text-amber-900 font-bold mb-1 flex items-center gap-1.5">
                    <Archive className="w-4 h-4 text-amber-800 shrink-0" />
                    <span>Current Batch Archiving Notice</span>
                  </p>
                  <p className="text-amber-800 font-medium">
                    Current active batch <strong>"{currentBatch}"</strong> ({students.length} students, {reports.length} reports) will be saved to the archive. Active student roster will be cleared for the incoming semester batch.
                  </p>
                </div>

                {/* Calendar Range Configuration for the Batch being Archived */}
                <div className="bg-emerald-50/80 border border-emerald-200/90 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-emerald-800 shrink-0" />
                      <span>Calendar Coverage Range (For Archive: "{currentBatch}")</span>
                    </p>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-200/60 text-emerald-900 rounded-full">
                      Required
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="bg-white/90 p-2.5 rounded-lg border border-amber-200/80 flex flex-col justify-between">
                      <span className="text-[10.5px] text-gray-500 font-bold uppercase tracking-wider">Batch to be Archived:</span>
                      <span className="font-black text-amber-950 text-xs mt-0.5">
                        {currentBatch}
                      </span>
                    </div>
                    <div className="bg-white/90 p-2.5 rounded-lg border border-emerald-200/80 flex flex-col justify-between">
                      <span className="text-[10.5px] text-gray-500 font-bold uppercase tracking-wider">Incoming Active Batch:</span>
                      <span className="font-black text-emerald-950 text-xs mt-0.5">
                        {newBatchName || `${newBatchYearInput} ${newBatchSem}`}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="batch-start-date" className="block text-[11px] font-bold text-gray-700 mb-1">
                        Start Month / Date:
                      </label>
                      <input
                        type="month"
                        id="batch-start-date"
                        name="batchStartDate"
                        value={newBatchStartMonth}
                        onChange={handleBatchStartMonthChange}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-emerald-300 rounded-lg focus:ring-2 focus:ring-emerald-500 font-semibold"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="batch-end-date" className="block text-[11px] font-bold text-gray-700 mb-1">
                        End Month / Date:
                      </label>
                      <input
                        type="month"
                        id="batch-end-date"
                        name="batchEndDate"
                        value={newBatchEndMonth}
                        min={newBatchStartMonth || undefined}
                        onChange={handleBatchEndMonthChange}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-emerald-300 rounded-lg focus:ring-2 focus:ring-emerald-500 font-semibold"
                        required
                      />
                    </div>
                  </div>

                  {newBatchStartMonth && newBatchEndMonth && newBatchEndMonth < newBatchStartMonth && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-1.5">
                      <span>⚠️ Invalid: End Month cannot be earlier than Start Month.</span>
                    </div>
                  )}

                  <p className="text-[10px] text-emerald-800 font-medium italic">
                    The selected calendar coverage range will serve as the official schedule matrix for batch <strong>"{currentBatch}"</strong> when viewed in archives.
                  </p>
                </div>


                <div>
                  <label htmlFor="confirm-batch" className="block text-xs font-bold text-gray-700 mb-1.5">
                    Type <span className="text-red-600 font-black">"confirm"</span> to continue:
                  </label>
                  <input
                    type="text"
                    id="confirm-batch"
                    name="confirmBatch"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder='Type "confirm" here...'
                    autoComplete="off"
                    className="w-full px-3.5 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 font-bold"
                    onKeyPress={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmNewBatch(); } }}
                  />
                </div>
              </div>

              <div className="flex space-x-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowNewBatchConfirm(false)}
                  className="flex-1 px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmNewBatch}
                  disabled={
                    confirmText.toLowerCase() !== 'confirm' ||
                    !newBatchStartMonth ||
                    !newBatchEndMonth ||
                    newBatchEndMonth < newBatchStartMonth
                  }
                  className="flex-1 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-gray-300 text-white rounded-xl font-black text-xs transition-all shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  Confirm &amp; Start Batch
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Enrollment Detail Modal */}
        {selectedEnrollment && (
          <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4 animate-fade-in overflow-hidden" onClick={() => setSelectedEnrollment(null)}>
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>

              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 bg-green-800 text-white rounded-t-2xl sm:rounded-t-2xl flex-shrink-0">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-bold truncate">{toTitleCase(selectedEnrollment.fullName)}</h3>
                  <p className="text-xs text-green-200 mt-0.5 truncate">{selectedEnrollment.studentId} · {selectedEnrollment.nstpComponent}</p>
                </div>
                <button type="button" onClick={() => setSelectedEnrollment(null)} className="p-1.5 hover:bg-green-700 rounded-lg transition-colors flex-shrink-0 ml-2 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Inspection Sub-Tabs Navigation */}
              <div className="flex items-center border-b border-gray-200 bg-gray-50/90 px-3 py-1.5 gap-1.5 overflow-x-auto shrink-0 select-none">
                {[
                  { id: 'all', label: 'All Details', icon: ClipboardList },
                  { id: 'docs', label: 'Photos & COR', icon: FileText },
                  { id: 'academic', label: 'Personal & Academic', icon: User },
                ].map((tab) => {
                  const TabIcon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEnrollmentReviewTab(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${enrollmentReviewTab === tab.id
                          ? 'bg-emerald-800 text-white shadow-xs'
                          : 'text-gray-600 hover:text-emerald-950 hover:bg-gray-200/70'
                        }`}
                    >
                      <TabIcon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Scrollable body */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">

                {/* 1. DOCUMENTS SECTION: 2x2 ID Photo & Submitted COR */}
                {(enrollmentReviewTab === 'all' || enrollmentReviewTab === 'docs') && (
                  <>
                    {/* Official 2x2 ID Portrait Photo Preview */}
                    <div className="p-3.5 border-b border-gray-200 bg-white">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-black text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                          <User className="w-4 h-4 text-emerald-700" /> Official 2x2 ID Portrait Photo
                        </p>
                        {(selectedEnrollment.id_photo_2x2 || selectedEnrollment.photo || selectedEnrollment.idPhoto2x2 || selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto) && (
                          <button
                            type="button"
                            onClick={() => setPhotoViewer(selectedEnrollment.id_photo_2x2 || selectedEnrollment.photo || selectedEnrollment.idPhoto2x2 || selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto)}
                            className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-300 shadow-2xs hover:bg-emerald-100 transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Expand 2x2 Fullscreen</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3.5 bg-gray-50/80 p-3 rounded-2xl border border-gray-200/80">
                        <div
                          className="w-22 h-22 sm:w-24 sm:h-24 aspect-square bg-gray-200 rounded-xl overflow-hidden border-2 border-emerald-500 shrink-0 shadow-sm relative group cursor-pointer"
                          onClick={() => setPhotoViewer(selectedEnrollment.id_photo_2x2 || selectedEnrollment.photo || selectedEnrollment.idPhoto2x2 || selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto)}
                          title="Click to expand 2x2 ID Photo"
                        >
                          {(selectedEnrollment.id_photo_2x2 || selectedEnrollment.photo || selectedEnrollment.idPhoto2x2 || selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto) ? (
                            <>
                              <img
                                src={selectedEnrollment.id_photo_2x2 || selectedEnrollment.photo || selectedEnrollment.idPhoto2x2 || selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto}
                                alt="2x2 ID Photo"
                                className="w-full h-full object-contain p-0.5 bg-white group-hover:scale-105 transition-transform"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                                <Eye className="w-4 h-4 text-white" />
                                <span>View</span>
                              </div>
                            </>
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 text-[10px] text-center p-1 font-bold">
                              <User className="w-6 h-6 mb-1 opacity-50" />
                              No Photo
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase px-2 py-0.5 rounded-full mb-1">
                            <CheckCircle className="w-3 h-3 text-emerald-600" /> Official Portrait ID
                          </span>
                          <h4 className="text-xs font-black text-gray-900 truncate">
                            {toTitleCase(selectedEnrollment.fullName || selectedEnrollment.student_name || 'Student 2x2 Photo')}
                          </h4>
                          <p className="text-[11px] text-gray-500 mt-0.5">Click thumbnail to inspect full size 2x2 portrait photo</p>
                        </div>
                      </div>
                    </div>

                    {/* Registration Form / Photo Document — Instant Inline Visual Preview */}
                    <div className="p-3.5 border-b border-gray-200 bg-emerald-50/40">
                      {(() => {
                        const audit = getRegformAuditStatus(selectedEnrollment, regformAudits);
                        if (audit.isSuspicious) {
                          return (
                            <div className="mb-3 p-3 sm:p-3.5 bg-amber-50 border-2 border-amber-400 rounded-2xl flex items-start gap-2.5 shadow-sm">
                              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                                  <p className="text-xs font-black text-amber-900 uppercase tracking-wide">Document Verification Alert</p>
                                  <button
                                    type="button"
                                    onClick={() => setPhotoViewer(`${import.meta.env.BASE_URL}id-photos/sample-cor.jpg`)}
                                    className="text-[10px] sm:text-[11px] font-black text-emerald-900 bg-white hover:bg-emerald-50 border border-emerald-400 px-2.5 py-1 rounded-xl shadow-2xs transition-all cursor-pointer flex items-center gap-1 active:scale-95"
                                    title="View official CvSU Naic COR specimen"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>View Official COR Specimen</span>
                                  </button>
                                </div>
                                <p className="text-[11.5px] text-amber-800 font-medium leading-relaxed">{audit.reason}</p>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      <div className="flex items-center justify-between mb-2 flex-wrap gap-1.5">
                        <p className="text-xs font-black text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-emerald-700" /> Submitted Registration Document / Form
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPhotoViewer(`${import.meta.env.BASE_URL}id-photos/sample-cor.jpg`)}
                            className="text-[10.5px] font-bold text-gray-700 hover:text-emerald-900 bg-white px-2.5 py-1 rounded-lg border border-gray-300 shadow-2xs hover:bg-emerald-50 transition-colors cursor-pointer flex items-center gap-1"
                            title="View official CvSU Naic COR specimen"
                          >
                            <FileText className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Example COR</span>
                          </button>
                          {(selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto || selectedEnrollment.reg_form) && (
                            <button
                              type="button"
                              onClick={() => setPhotoViewer(selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto || selectedEnrollment.reg_form)}
                              className="text-[10.5px] font-bold text-emerald-800 hover:text-emerald-950 bg-white px-2.5 py-1 rounded-lg border border-emerald-300 shadow-2xs hover:bg-emerald-100 transition-colors cursor-pointer flex items-center gap-1"
                            >
                              <Maximize2 className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Expand Fullscreen</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <RegistrationDocumentPreview
                        documentUrl={selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto || selectedEnrollment.reg_form}
                        onExpand={() => setPhotoViewer(selectedEnrollment.registration_photo || selectedEnrollment.registrationPhoto || selectedEnrollment.reg_form)}
                        isFullscreen={false}
                      />
                    </div>
                  </>
                )}

                {/* 2. PERSONAL & ACADEMIC SECTION (Combined with Demographic & Health) */}
                {(enrollmentReviewTab === 'all' || enrollmentReviewTab === 'academic') && (() => {
                  const lastName = toTitleCase(selectedEnrollment.lastName || (selectedEnrollment.fullName?.includes(',') ? selectedEnrollment.fullName.split(',')[0]?.trim() : '—'));
                  const firstName = toTitleCase(selectedEnrollment.firstName || (selectedEnrollment.fullName?.includes(',') ? selectedEnrollment.fullName.split(',')[1]?.trim().split(' ')[0] : '—'));
                  const middleName = toTitleCase(selectedEnrollment.middleName || '—');
                  const suffix = selectedEnrollment.suffix || '—';
                  const studentId = selectedEnrollment.studentId || selectedEnrollment.student_id || '—';
                  const email = selectedEnrollment.email || '—';
                  const contactNo = selectedEnrollment.contactNumber || selectedEnrollment.contact_number || '—';
                  const fbAccount = selectedEnrollment.facebookAccount || selectedEnrollment.facebook_account || selectedEnrollment.facebook || '—';
                  const birthDateStr = (() => {
                    const b = selectedEnrollment.birthDate || selectedEnrollment.birth_date;
                    if (b) {
                      try {
                        const d = new Date(b);
                        if (!isNaN(d.getTime())) return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(d);
                      } catch (_) { }
                    }
                    if (selectedEnrollment.birthYear && selectedEnrollment.birthMonth && selectedEnrollment.birthDay) {
                      try {
                        const d = new Date(`${selectedEnrollment.birthYear}-${String(selectedEnrollment.birthMonth).padStart(2, '0')}-${String(selectedEnrollment.birthDay).padStart(2, '0')}`);
                        if (!isNaN(d.getTime())) return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(d);
                      } catch (_) { }
                    }
                    return b || '—';
                  })();
                  const age = selectedEnrollment.age ? `${selectedEnrollment.age} yrs old` : '—';
                  const sex = selectedEnrollment.sex || selectedEnrollment.gender || '—';
                  const civilStatus = selectedEnrollment.civilStatus || selectedEnrollment.civil_status || '—';
                  const voterRaw = selectedEnrollment.registeredVoter || selectedEnrollment.registered_voter || selectedEnrollment.isVoter;
                  const isVoter = String(voterRaw || '').trim().toLowerCase() === 'yes';
                  const bloodType = selectedEnrollment.bloodType || selectedEnrollment.blood_type || '—';
                  const height = selectedEnrollment.height ? (String(selectedEnrollment.height).includes('cm') ? selectedEnrollment.height : `${selectedEnrollment.height} cm`) : '—';
                  const weight = selectedEnrollment.weight ? (String(selectedEnrollment.weight).includes('kg') ? selectedEnrollment.weight : `${selectedEnrollment.weight} kg`) : '—';
                  const street = selectedEnrollment.street || '—';
                  const municipality = selectedEnrollment.municipality || '—';
                  const province = selectedEnrollment.province || '—';
                  const fullAddress = selectedEnrollment.address || selectedEnrollment.homeAddress || (selectedEnrollment.street ? `${selectedEnrollment.street}, ${selectedEnrollment.municipality || ''}, ${selectedEnrollment.province || ''}` : '—');
                  const emPerson = selectedEnrollment.emergencyContact || selectedEnrollment.emergency_contact || selectedEnrollment.emergencyName || '—';
                  const emNumber = selectedEnrollment.emergencyNumber || selectedEnrollment.emergency_number || selectedEnrollment.emergencyContactNumber || '—';
                  const program = selectedEnrollment.program || selectedEnrollment.course || '—';
                  const section = selectedEnrollment.section || '—';
                  const yearLevel = selectedEnrollment.yearLevel || selectedEnrollment.year_level || selectedEnrollment.year || '—';
                  const nstpTrack = selectedEnrollment.nstpComponent || selectedEnrollment.nstp_component || selectedEnrollment.department || '—';

                  return (
                    <div className="p-3.5 space-y-4 bg-white">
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
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Last Name</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {lastName}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">First Name</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {firstName}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Middle Name</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {middleName}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Suffix</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {suffix}
                            </div>
                          </div>
                        </div>

                        {/* Student ID and Email */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 mt-2.5 sm:mt-3">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Student No. (9 digits)</label>
                            <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs truncate">
                              {studentId}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Email Address</label>
                            <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {email}
                            </div>
                          </div>
                        </div>

                        {/* Birthdate, Age, Civil Status, Sex, Registered Voter */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5 mt-2.5 sm:mt-3">
                          <div className="min-w-0 col-span-2 sm:col-span-1">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1">Birthdate</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-[13px] bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs whitespace-normal break-words leading-tight flex items-center min-h-[38px] sm:min-h-[42px]" title={birthDateStr}>
                              {birthDateStr}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Age</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-gray-100 border border-gray-200 rounded-xl font-black text-emerald-950 shadow-2xs truncate">
                              {age}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Civil Status</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {civilStatus}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Sex</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {sex}
                            </div>
                          </div>
                          <div className="min-w-0 col-span-2 sm:col-span-1">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Registered Voter?</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                              <span className={`inline-block font-black text-xs px-2.5 py-0.5 rounded-full truncate ${isVoter
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-amber-100 text-amber-900 border border-amber-300'
                                }`}>
                                {isVoter ? 'Yes' : (voterRaw ? 'No' : '—')}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Contact Number & Facebook Profile */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 mt-2.5 sm:mt-3">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Contact No. (11 digits)</label>
                            <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs truncate">
                              {contactNo}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Facebook Account / Profile Link</label>
                            <div className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {fbAccount && fbAccount !== '—' ? (
                                <a
                                  href={fbAccount.startsWith('http') ? fbAccount : `https://${fbAccount}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-emerald-700 underline hover:text-emerald-900 truncate block"
                                >
                                  {fbAccount}
                                </a>
                              ) : '—'}
                            </div>
                          </div>
                        </div>

                        {/* Height, Weight, Blood Type */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 mt-2.5 sm:mt-3">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Height</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {height}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Weight</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {weight}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Blood Type</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {bloodType}
                            </div>
                          </div>
                        </div>

                        {/* Complete Address */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5 mt-2.5 sm:mt-3">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Street / Barangay</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {street}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Municipality / City</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {municipality}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Province</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {province}
                            </div>
                          </div>
                          <div className="sm:col-span-3 min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Full Combined Address</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs break-words">
                              {fullAddress}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Step 2: Academic Information */}
                      <div className="bg-gray-50/70 rounded-2xl p-3.5 sm:p-5 border border-gray-200/80 shadow-2xs">
                        <div className="flex items-center gap-2.5 mb-4 pb-2.5 border-b border-gray-200/80">
                          <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
                            <GraduationCap className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wider">2. Academic Information</h4>
                            <p className="text-[10.5px] sm:text-xs text-gray-500 font-medium">Selected degree program, section, year level, and official NSTP component</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Program</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-black text-emerald-950 shadow-2xs truncate">
                              {program}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Section</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs font-mono truncate">
                              {section}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Year Level</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {yearLevel}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">NSTP Component</label>
                            <div className="w-full h-10 px-2.5 sm:px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider truncate ${nstpTrack === 'CWTS' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                                  nstpTrack === 'LTS' ? 'bg-purple-100 text-purple-800 border border-purple-300' :
                                    nstpTrack === 'ROTC' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                                      'bg-gray-100 text-gray-800 border border-gray-200'
                                }`}>
                                {nstpTrack}
                              </span>
                            </div>
                          </div>
                          <div className="min-w-0 col-span-2 sm:col-span-1">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Enrollment Type</label>
                            <div className="w-full h-10 px-2.5 sm:px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs flex items-center">
                              {String(selectedEnrollment.enrollment_type || selectedEnrollment.enrollmentType || '').toLowerCase().includes('cross') ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-500 text-white shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
                                  Cross-Enrollee
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-blue-600 text-white shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0"></span>
                                  Regular
                                </span>
                              )}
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

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Emergency Contact Person</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-bold text-gray-900 shadow-2xs truncate">
                              {emPerson}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1 truncate">Emergency Contact No.</label>
                            <div className="w-full px-2.5 sm:px-3 py-2 text-xs sm:text-sm bg-white border border-gray-200 rounded-xl font-mono font-bold text-gray-900 shadow-2xs truncate">
                              {emNumber}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* NSTP Track & Section Assignment */}
                <div className="p-3.5 pt-0">
                  {(() => {
                    const track = String(selectedEnrollment.nstpComponent || selectedEnrollment.department || 'CWTS').toUpperCase().trim();
                    const allowedSections = getAvailableSectionsForDept(track);
                    return (
                      <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 block">Enrolled Component</span>
                          <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5 mt-0.5">
                            <span className="inline-block w-2 h-2 rounded-full bg-emerald-600"></span>
                            {track} Component
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <label htmlFor="modal-assign-nstp-section" className="text-xs font-bold text-emerald-900 whitespace-nowrap">
                            Assign Section:
                          </label>
                          <select
                            id="modal-assign-nstp-section"
                            value={assignNstpSection}
                            onChange={(e) => setAssignNstpSection(e.target.value)}
                            className="px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-black text-emerald-950 focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer shadow-xs"
                          >
                            {allowedSections.map((sec) => (
                              <option key={sec} value={sec}>{sec}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Submission Status & Timestamp Footer */}
                <div className="p-3.5 pt-0">
                  <div className="flex items-center justify-between bg-amber-50/80 border border-amber-200/80 rounded-xl px-3.5 py-2.5 text-xs shadow-2xs">
                    <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 rounded-full font-black uppercase text-[10px] tracking-wider">
                      Status: {selectedEnrollment.status || 'Pending'}
                    </span>
                    <span className="text-gray-500 font-bold">
                      Submitted: {selectedEnrollment.submitted_at ? new Date(selectedEnrollment.submitted_at).toLocaleDateString() : 'Just now'}
                    </span>
                  </div>
                </div>

              </div>

              {/* Sticky action buttons */}
              <div className="flex-shrink-0 border-t bg-white p-3 grid grid-cols-3 gap-2">
                <button type="button"
                  onClick={() => {
                    const track = String(selectedEnrollment.nstpComponent || selectedEnrollment.department || 'CWTS').toUpperCase().trim();
                    const allowedSections = getAvailableSectionsForDept(track);
                    const finalSec = (assignNstpSection && allowedSections.includes(assignNstpSection)) ? assignNstpSection : (allowedSections[0] || `${track} 1`);
                    showConfirm(`Approve enrollment for ${selectedEnrollment.fullName} and assign to ${finalSec}? Official Digital ID will be automatically sent to their email.`, async () => {
                      try {
                        await approveEnrollment(selectedEnrollment.id, finalSec);
                        setSelectedEnrollment(null);
                      } catch { }
                    });
                  }}
                  className="col-span-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" /> Approve
                </button>
                <button type="button"
                  onClick={() => showConfirm(`Decline enrollment for ${selectedEnrollment.fullName}?`, async () => {
                    try {
                      await declineEnrollment(selectedEnrollment.id);
                      setSelectedEnrollment(null);
                    } catch { }
                  })}
                  className="col-span-1 bg-red-500 hover:bg-red-600 text-white py-2.5 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                >
                  <X className="w-4 h-4" /> Decline
                </button>
                <button type="button"
                  onClick={() => setSelectedEnrollment(null)}
                  className="col-span-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Full-screen photo lightbox */}
        {photoViewer && (
          <div
            className="fixed inset-0 bg-black/95 z-[9999] flex flex-col p-0 sm:p-2 animate-fade-in"
            onClick={() => setPhotoViewer(null)}
          >
            <div className="flex-shrink-0 flex items-center justify-between px-3 sm:px-4 py-2.5 bg-black/80 border-b border-white/10">
              <span className="text-white text-xs sm:text-sm font-black flex items-center gap-2 truncate pr-2">
                <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {typeof photoViewer === 'string' && photoViewer.includes('sample-cor')
                    ? 'Official CvSU Naic COR Document Specimen (Sample Standard)'
                    : 'Document & Photo Full View'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPhotoViewer(null)}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 w-full h-full flex flex-col items-center justify-center overflow-auto p-1.5 sm:p-3 touch-pan-x touch-pan-y" onClick={e => e.stopPropagation()}>
              {typeof photoViewer === 'string' && (photoViewer.startsWith('data:application/pdf') || photoViewer.endsWith('.pdf')) ? (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gray-900 rounded-xl p-2 sm:p-4">
                  <div className="flex-1 w-full max-h-[85vh] overflow-auto flex items-center justify-center">
                    <RegistrationDocumentPreview
                      documentUrl={photoViewer}
                      isFullscreen={true}
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-3 shrink-0">
                    <a
                      href={photoViewer}
                      download="Registration_Form.pdf"
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> Download PDF File
                    </a>
                  </div>
                </div>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center overflow-auto">
                  <img
                    src={photoViewer}
                    alt="Document full preview"
                    className="max-w-full max-h-[82vh] sm:max-h-[88vh] w-auto h-auto object-contain rounded-xl shadow-2xl mx-auto select-none"
                    style={{ touchAction: 'pinch-zoom' }}
                  />
                  <div className="mt-2 flex items-center gap-2">
                    <a
                      href={photoViewer}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold rounded-xl border border-white/20 transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Open Full Quality in New Tab</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Archive Detail View Modal */}
        {showArchiveDetails && archiveViewData && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowArchiveDetails(false)}>
            <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="sticky top-0 bg-emerald-900 text-white p-4 flex flex-wrap items-center justify-between gap-3 rounded-t-xl z-20 shadow-md">
                <h3 className="text-base sm:text-lg font-bold flex items-center">
                  <Archive className="w-5 h-5 mr-2 text-amber-300" />
                  Batch {archiveViewData.year} Archive Details
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Form A Button */}
                  <button
                    type="button"
                    onClick={() => setArchiveExportModal({ formType: 'Form A', data: archiveViewData })}
                    className="bg-amber-400 hover:bg-amber-300 text-emerald-950 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer active:scale-95 border border-amber-500/50"
                    title="Export CHED Form 2-A Summary Matrix (PDF or Excel)"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-950" />
                    <span>Form A</span>
                  </button>

                  {/* Form B Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveExportDept('All');
                      setArchiveExportModal({ formType: 'Form B', data: archiveViewData });
                    }}
                    className="bg-amber-400 hover:bg-amber-300 text-emerald-950 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer active:scale-95 border border-amber-500/50"
                    title="Export Official CHED Form B Masterlist (PDF or Excel)"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-950" />
                    <span>Form B</span>
                  </button>
                </div>
              </div>

              <div className="p-3 sm:p-6 space-y-3 sm:space-y-5">
                {/* Archive Summary */}
                {(() => {
                  const stList = archiveViewData?.studentData || [];
                  const totalStudents = stList.length || archiveViewData?.students || 0;
                  const yrStr = String(archiveViewData?.year || '');
                  const is1stSemOnly = yrStr.toLowerCase().includes('1st') || (!yrStr.toLowerCase().includes('2nd') && stList.every(s => !s.final_grade_2 && s.semester === '1st Semester'));

                  // Detailed student evaluation function synchronized with StudentManagement
                  const evalStudent = (student) => {
                    const g1 = String(student.final_grade_1 || student.grade_sem1 || (student.semester === '1st Semester' ? student.final_grade : '') || '').trim();
                    const g2 = String(student.final_grade_2 || student.grade_sem2 || (student.semester === '2nd Semester' ? student.final_grade : '') || '').trim();
                    const rawFinal = String(student.final_grade || student.grade || '').trim();
                    const rawStatus = String(student.status || '').toLowerCase().trim();
                    const rawRemarks = String(student.remarks || '').trim().toLowerCase();

                    // Check for failure: explicitly failed status, or failed remark, or 5.00 grade in the relevant semester
                    const isExplicitFailed = rawStatus === 'failed' || rawRemarks === 'failed' || rawFinal === '5.00' ||
                      (is1stSemOnly ? g1 === '5.00' : (g2 === '5.00' || g1 === '5.00'));

                    // Check for drop
                    const isExplicitDropped = rawStatus === 'dropped' || rawRemarks === 'dropped' || rawFinal === 'drp' ||
                      (is1stSemOnly ? g1 === 'DRP' : (g2 === 'DRP' || g1 === 'DRP'));

                    // Check for incomplete
                    const isExplicitInc = rawStatus === 'incomplete' || rawRemarks === 'incomplete' || rawFinal === 'inc' ||
                      (is1stSemOnly ? g1 === 'INC' : (g2 === 'INC' || rawFinal === 'INC'));

                    if (isExplicitFailed) {
                      return { isPass: false, isFail: true, isInc: false, isDrp: false, displayGrade: '5.00', badgeText: 'FAILED', badgeColor: 'bg-rose-100 text-rose-800 border-rose-300' };
                    }
                    if (isExplicitDropped) {
                      return { isPass: false, isFail: false, isInc: false, isDrp: true, displayGrade: 'DRP', badgeText: 'DROPPED', badgeColor: 'bg-purple-100 text-purple-800 border-purple-300' };
                    }
                    if (isExplicitInc) {
                      return { isPass: false, isFail: false, isInc: true, isDrp: false, displayGrade: 'INC', badgeText: 'INCOMPLETE', badgeColor: 'bg-amber-100 text-amber-800 border-amber-300' };
                    }

                    const gradeToCheck = is1stSemOnly ? (g1 || rawFinal) : (g2 || rawFinal || g1);
                    const n = parseFloat(gradeToCheck);
                    const isPassingGrade = !isNaN(n) && n >= 1.0 && n <= 3.0;

                    if (isPassingGrade) {
                      return {
                        isPass: true,
                        isFail: false,
                        isInc: false,
                        isDrp: false,
                        displayGrade: gradeToCheck,
                        badgeText: is1stSemOnly ? 'PASSED (1ST SEM)' : 'GRADUATED',
                        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      };
                    }

                    return {
                      isPass: false,
                      isFail: false,
                      isInc: false,
                      isDrp: false,
                      displayGrade: gradeToCheck || '-',
                      badgeText: String(student.status || 'Active').toUpperCase(),
                      badgeColor: 'bg-gray-100 text-gray-700 border-gray-200'
                    };
                  };

                  const evaluated = stList.map(s => ({ ...s, ev: evalStudent(s) }));
                  const totalPass = evaluated.filter(s => s.ev.isPass).length;
                  const totalFail = evaluated.filter(s => s.ev.isFail).length;
                  const totalInc = evaluated.filter(s => s.ev.isInc).length;
                  const totalDrp = evaluated.filter(s => s.ev.isDrp).length;
                  const totalPending = evaluated.filter(s => !s.ev.isPass && !s.ev.isFail && !s.ev.isInc && !s.ev.isDrp).length;

                  const regularCount = stList.filter(s => !String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross')).length;
                  const crossCount = stList.filter(s => String(s.enrollment_type || s.enrollmentType || '').toLowerCase().includes('cross')).length;

                  const getTrackPass = (track) => evaluated.filter(s => (s.department || '').toUpperCase().includes(track) && s.ev.isPass).length;
                  const getTrackFail = (track) => evaluated.filter(s => (s.department || '').toUpperCase().includes(track) && s.ev.isFail).length;
                  const getTrackTotal = (track) => evaluated.filter(s => (s.department || '').toUpperCase().includes(track)).length;

                  const cwtsTotal = stList.length > 0 ? getTrackTotal('CWTS') : (archiveViewData?.cwts || archiveViewData?.data?.cwts || 0);
                  const ltsTotal = stList.length > 0 ? getTrackTotal('LTS') : (archiveViewData?.lts || archiveViewData?.data?.lts || 0);
                  const rotcTotal = stList.length > 0 ? getTrackTotal('ROTC') : (archiveViewData?.rotc || archiveViewData?.data?.rotc || 0);

                  const evaluatedCount = totalPass + totalFail + totalInc + totalDrp;
                  const passRate = evaluatedCount > 0 ? Math.round((totalPass / evaluatedCount) * 100) : (totalStudents > 0 ? Math.round((totalPass / totalStudents) * 100) : 0);

                  return (
                    <div className="space-y-4">
                      <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 sm:p-5 shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 sm:mb-4">
                          <div>
                            <h4 className="text-sm sm:text-base font-black text-amber-950 uppercase tracking-wider">
                              Archive {is1stSemOnly ? 'Enrollees & Semestral Completion' : 'Enrollees & Graduates'} Summary
                            </h4>
                            <p className="text-[11px] sm:text-xs text-amber-800 font-medium">
                              Official verified demographic distribution, passing status, and failure records
                            </p>
                          </div>
                          <span className="text-xs font-black px-3 py-1 rounded-full bg-amber-200/90 text-amber-950 border border-amber-300 shadow-2xs">
                            {archiveViewData?.year || 'Academic Year'}
                          </span>
                        </div>

                        {/* Primary KPI Cards */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-center mb-3">
                          <div className="bg-white rounded-xl p-3 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-xl sm:text-2xl font-black text-blue-600">{totalStudents}</p>
                              <p className="text-xs font-bold text-gray-700">Total Enrollees</p>
                            </div>
                            <p className="text-[11px] text-blue-700 font-extrabold mt-1">
                              {crossCount > 0 ? `${regularCount} Regular • ${crossCount} Cross` : '100% Cohort Size'}
                            </p>
                          </div>

                          <div className="bg-white rounded-xl p-3 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-xl sm:text-2xl font-black text-emerald-600">{totalPass}</p>
                              <p className="text-xs font-bold text-gray-700">
                                {is1stSemOnly ? 'Passed (1st Sem)' : 'Total Graduates'}
                              </p>
                            </div>
                            <p className="text-[11px] text-emerald-700 font-extrabold mt-1">{passRate}% Pass Rate</p>
                          </div>

                          <div className="bg-white rounded-xl p-3 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-xl sm:text-2xl font-black text-rose-600">{totalFail}</p>
                              <p className="text-xs font-bold text-gray-700">Failed</p>
                            </div>
                            <p className="text-[11px] text-rose-700 font-extrabold mt-1">
                              {totalFail > 0 ? `${totalFail} Failed Grade` : 'Zero Failures'}
                            </p>
                          </div>

                          <div className="bg-white rounded-xl p-3 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-xl sm:text-2xl font-black text-amber-600">{totalInc + totalDrp}</p>
                              <p className="text-xs font-bold text-gray-700">INC / Dropped</p>
                            </div>
                            <p className="text-[11px] text-amber-800 font-extrabold mt-1">
                              {totalInc} INC • {totalDrp} DRP
                            </p>
                          </div>
                        </div>

                        {/* Pending Rating notice if any */}
                        {totalPending > 0 && (
                          <div className="mb-3 p-2.5 rounded-xl bg-blue-50/80 border border-blue-200/80 text-blue-900 text-xs font-bold flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                              <span>In Progress / Pending Final Evaluation:</span>
                            </span>
                            <span className="font-black text-blue-950 font-mono">
                              {totalPending} student(s) pending semestral rating
                            </span>
                          </div>
                        )}

                        {/* Component Breakdown Badges */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-amber-200/60 text-xs">
                          <div className="bg-white/80 rounded-xl p-2.5 border border-amber-100 flex items-center justify-between">
                            <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                              CWTS: {cwtsTotal} Students
                            </span>
                            <span className="font-mono text-[11px] font-black text-emerald-800">
                              {getTrackPass('CWTS')} Passed {getTrackFail('CWTS') > 0 ? `• ${getTrackFail('CWTS')} Failed` : ''}
                            </span>
                          </div>

                          <div className="bg-white/80 rounded-xl p-2.5 border border-amber-100 flex items-center justify-between">
                            <span className="font-bold text-purple-950 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block"></span>
                              LTS: {ltsTotal} Students
                            </span>
                            <span className="font-mono text-[11px] font-black text-purple-800">
                              {getTrackPass('LTS')} Passed {getTrackFail('LTS') > 0 ? `• ${getTrackFail('LTS')} Failed` : ''}
                            </span>
                          </div>

                          <div className="bg-white/80 rounded-xl p-2.5 border border-amber-100 flex items-center justify-between">
                            <span className="font-bold text-rose-950 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
                              ROTC: {rotcTotal} Students
                            </span>
                            <span className="font-mono text-[11px] font-black text-rose-800">
                              {getTrackPass('ROTC')} Passed {getTrackFail('ROTC') > 0 ? `• ${getTrackFail('ROTC')} Failed` : ''}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Student Information Section */}
                      <div>
                        <h4 className="text-md font-semibold text-green-800 mb-3 border-b pb-2 flex items-center justify-between">
                          <span className="flex items-center">
                            <Users className="w-5 h-5 mr-2" />
                            Student Information &amp; Official Grade Records
                          </span>
                          <span className="text-xs font-bold text-gray-500">
                            {evaluated.length} Students Listed
                          </span>
                        </h4>
                        <ArchiveStudentsTable evaluated={evaluated} emptyMessage="Student details not available in archive" />
                      </div>
                    </div>
                  );
                })()}

                {/* Report Details Section */}
                <div>
                  <h4 className="text-md font-semibold text-green-800 mb-3 border-b pb-2 flex items-center">
                    <FileText className="w-5 h-5 mr-2" />
                    Report Details
                  </h4>
                  {archiveViewData.reportData && archiveViewData.reportData.length > 0 ? (
                    <div className="space-y-3">
                      {archiveViewData.reportData.map((report, idx) => (
                        <div key={idx} className="bg-gray-50 rounded-lg p-4">
                          <div className="flex items-center justify-between mb-2">
                            <h5 className="font-medium text-gray-800">{report.title}</h5>
                            <span className={`px-2 py-1 rounded text-xs ${report.department === 'CWTS' ? 'bg-green-100 text-green-700' :
                                report.department === 'LTS' ? 'bg-purple-100 text-purple-700' :
                                  report.department === 'ROTC' ? 'bg-red-100 text-red-700' :
                                    'bg-blue-100 text-blue-700'
                              }`}>
                              {report.department}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 mb-2">{report.description}</p>
                          <div className="flex items-center gap-3 mt-1 text-xs text-gray-500">
                            {report.due_date && <span>Due: {new Date(report.due_date).toLocaleDateString()}</span>}
                            <span>{report.submission_count ?? report.submissions?.length ?? 0} submission(s)</span>
                            {report.created_by_name && <span>By: {report.created_by_name}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-gray-500 text-center py-4">Report details not available in archive</p>
                  )}
                </div>

                {/* Calendar & Activities Schedule Section */}
                <div>
                  <h4 className="text-md font-semibold text-green-800 mb-3 border-b pb-2 flex items-center justify-between">
                    <span className="flex items-center">
                      <Calendar className="w-5 h-5 mr-2" />
                      Academic &amp; Training Calendar Schedule
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowArchiveDetails(false);
                        navigate('/calendar');
                      }}
                      className="text-xs text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <span>Open Calendar Page &rarr;</span>
                    </button>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(() => {
                      const customCalendar = archiveViewData?.calendarData || archiveViewData?.data?.calendarData;
                      let events = Array.isArray(customCalendar) && customCalendar.length > 0 ? [...customCalendar] : [];

                      // Automatically load official Philippine Holidays for this batch semester if empty or merge missing
                      const autoBatchHolidays = getPhilippineHolidaysForBatch(
                        archiveViewData?.year,
                        archiveViewData?.start_month || archiveViewData?.data?.start_month,
                        archiveViewData?.end_month || archiveViewData?.data?.end_month
                      );

                      if (events.length === 0) {
                        events = autoBatchHolidays;
                      } else {
                        const existingKeys = new Set(events.map(e => `${e.date}_${(e.title || '').trim().toLowerCase()}`));
                        for (const hol of autoBatchHolidays) {
                          const key = `${hol.date}_${(hol.title || '').trim().toLowerCase()}`;
                          if (!existingKeys.has(key)) {
                            events.push(hol);
                          }
                        }
                        events.sort((a, b) => new Date(a.date) - new Date(b.date));
                      }

                      if (events.length === 0) {
                        return <p className="text-gray-500 text-xs col-span-2 text-center py-3 font-medium">No activity schedule recorded for this batch archive.</p>;
                      }
                      return events.map((ev, i) => (
                        <div key={i} className="bg-gray-50 rounded-xl p-3 border border-gray-200 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-xs font-black text-emerald-950">{ev.title}</span>
                              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${ev.category === 'Holiday' || ev.type === 'holiday' ? 'bg-amber-100 text-amber-900 border border-amber-300' :
                                  ev.dept === 'CWTS' ? 'bg-green-100 text-green-800' :
                                    ev.dept === 'LTS' ? 'bg-purple-100 text-purple-800' :
                                      ev.dept === 'ROTC' ? 'bg-red-100 text-red-800' :
                                        'bg-blue-100 text-blue-800'
                                }`}>{ev.category === 'Holiday' || ev.type === 'holiday' ? 'PH Holiday' : (ev.dept || 'All')}</span>
                            </div>
                            <p className="text-[11px] text-gray-600 mb-1.5">{ev.desc || ev.description}</p>
                          </div>
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md inline-flex items-center gap-1 w-fit">
                            <Calendar className="w-3 h-3 text-emerald-700 shrink-0" />
                            <span>{ev.date}</span>
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>

                {/* Letter Formats Section */}
                {/* Letter Formats Section */}
                <div>
                  <h4 className="text-md font-semibold text-green-800 mb-3 border-b pb-2 flex items-center justify-between">
                    <span className="flex items-center">
                      <FileCheck className="w-5 h-5 mr-2 text-emerald-700" />
                      Official Letter Formats &amp; Attachments
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowArchiveDetails(false);
                        navigate('/letter-formats');
                      }}
                      className="text-xs text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <span>Open Letter Formats Page &rarr;</span>
                    </button>
                  </h4>

                  {(() => {
                    const savedTemplates = (() => {
                      try {
                        const raw = localStorage.getItem('nstp_letter_templates');
                        return raw ? JSON.parse(raw) : [];
                      } catch (_) { return []; }
                    })();
                    const displayLetters = (archiveViewData.letterData && archiveViewData.letterData.length > 0)
                      ? archiveViewData.letterData
                      : savedTemplates;

                    const addedCount = displayLetters.filter(l => l.isCustom || l.isAdded || l.file?.data).length;
                    const removedCount = archiveViewData.deletedLetters?.length || 0;

                    return (
                      <div className="space-y-3">
                        {/* Summary of Archived Letter Formats */}
                        <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-4 text-xs">
                            <div>
                              <span className="text-gray-500 block text-[10.5px] uppercase font-bold">Total Formats</span>
                              <span className="text-sm font-black text-emerald-950">{displayLetters.length} Templates</span>
                            </div>
                            <div className="h-6 w-px bg-emerald-200" />
                            <div>
                              <span className="text-gray-500 block text-[10.5px] uppercase font-bold">Official Templates (Admin)</span>
                              <span className="text-sm font-black text-emerald-700">
                                {displayLetters.filter(l => l.createdByRole === 'admin' || l.createdBy === 'Admin' || l.createdBy === 'NSTP Administrator').length}
                              </span>
                            </div>
                            <div className="h-6 w-px bg-emerald-200" />
                            <div>
                              <span className="text-gray-500 block text-[10.5px] uppercase font-bold">Batch Formats (Instructor)</span>
                              <span className="text-sm font-black text-purple-700">
                                {displayLetters.filter(l => !(l.createdByRole === 'admin' || l.createdBy === 'Admin' || l.createdBy === 'NSTP Administrator')).length}
                              </span>
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-emerald-900 bg-emerald-100/90 px-3 py-1 rounded-xl border border-emerald-300">
                            Archived Batch Snapshot
                          </span>
                        </div>

                        {displayLetters.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {displayLetters.map((letter, idx) => (
                              <div key={idx} className="bg-gray-50 rounded-xl p-3.5 border border-gray-200 flex flex-col justify-between hover:border-emerald-300 transition-colors">
                                <div>
                                  <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <span className="text-xs font-bold text-gray-800 truncate">{letter.title}</span>
                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
                                      {letter.department || 'All'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-600 line-clamp-2 mb-2">{letter.description}</p>
                                </div>
                                <div className="flex items-center justify-between text-[11px] bg-white p-2 rounded-lg border border-gray-100 mt-1">
                                  <span className="truncate max-w-[140px] font-medium text-gray-700">{letter.file?.name || `${letter.title}.doc`}</span>
                                  <button
                                    type="button"
                                    onClick={() => downloadOfficialLetter(letter, archiveViewData.year)}
                                    className="px-2.5 py-1 text-[11px] font-black bg-emerald-800 hover:bg-emerald-700 text-amber-300 rounded-lg transition-all shadow-2xs cursor-pointer flex items-center gap-1 shrink-0 active:scale-95"
                                  >
                                    <Download className="w-3 h-3 text-amber-300" />
                                    <span>Download</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-gray-500 text-center py-4 bg-gray-50 rounded-xl border border-dashed border-gray-200 text-xs">
                            No custom formats added or removed. All official templates are retained and available for the new batch.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Archive Metadata */}
                <div className="bg-gray-50 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-gray-700 mb-2">Archive Information</h4>
                  <div className="text-sm text-gray-600 space-y-1">
                    <p><span className="font-medium">Batch Year:</span> {archiveViewData.year}</p>
                    <p><span className="font-medium">Total Reports:</span> {archiveViewData.reports || 0}</p>
                    <p><span className="font-medium">Archived Date:</span> {archiveViewData.archivedAt ? new Date(archiveViewData.archivedAt).toLocaleDateString() : 'N/A'}</p>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="sticky bottom-0 bg-white p-4 border-t flex flex-wrap gap-2 justify-end items-center">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowArchiveDetails(false)}
                    className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowArchiveDetails(false);
                      handleBackToCurrent();
                    }}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-emerald-950 text-xs font-black rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Back to Current</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── ARCHIVE EXPORT FORMAT SELECTION MODAL (PDF or Excel) ── */}
        {archiveExportModal && (
          <div
            className="fixed inset-0 bg-emerald-950/75 backdrop-blur-xs flex items-center justify-center z-[60] p-4 animate-fade-in"
            onClick={() => !isExportingArchive && setArchiveExportModal(null)}
          >
            <div
              className="bg-white rounded-3xl shadow-2xl border border-emerald-800/40 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 flex items-center justify-between border-b border-emerald-800/60 shadow-md">
                <div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                    Export CHED {archiveExportModal.formType}
                  </h3>
                  <p className="text-[11px] text-emerald-300 font-medium">
                    {archiveExportModal.formType === 'Form A'
                      ? 'OSDS-NSTP Form 2-A Summary Matrix'
                      : 'Official Student Directory & Masterlist'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isExportingArchive}
                  onClick={() => setArchiveExportModal(null)}
                  className="p-1.5 text-emerald-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {/* Batch Info Pill */}
                <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-xs text-emerald-950 flex items-center justify-between">
                  <span className="font-bold text-gray-500">Academic Batch:</span>
                  <span className="font-black text-amber-800">
                    Batch {archiveExportModal.data?.year || 'Archived'}
                  </span>
                </div>


                <div className="space-y-1">
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                    Select Download Format
                  </label>
                  <p className="text-[11px] text-gray-500">
                    Choose whether to download official printable PDF or editable Excel spreadsheet:
                  </p>
                </div>

                {/* Format Selection Action Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* PDF Option Card */}
                  <button
                    type="button"
                    disabled={isExportingArchive}
                    onClick={async () => {
                      try {
                        setIsExportingArchive(true);
                        if (archiveExportModal.formType === 'Form A') {
                          await downloadChedFormAPdf(archiveExportModal.data);
                          if (showToast) showToast('CHED Form 2-A PDF downloaded successfully!', 'success');
                        } else {
                          await downloadChedFormBPdf(archiveExportModal.data, null, archiveExportDept);
                          const componentLabel = archiveExportDept === 'All' ? 'All Components' : archiveExportDept;
                          if (showToast) showToast(`CHED Form B (${componentLabel}) PDF downloaded successfully!`, 'success');
                        }
                        setArchiveExportModal(null);
                      } catch (err) {
                        console.error('Export PDF error:', err);
                        if (showToast) showToast('Failed to generate PDF. Please try again.', 'error');
                      } finally {
                        setIsExportingArchive(false);
                      }
                    }}
                    className="group flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-amber-300 hover:border-amber-500 bg-gradient-to-b from-amber-50/60 to-amber-100/50 hover:from-amber-100 hover:to-amber-200/70 transition-all cursor-pointer shadow-xs active:scale-95 disabled:opacity-50 text-center"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-amber-400 text-emerald-950 flex items-center justify-center mb-2.5 shadow-sm group-hover:scale-110 transition-transform">
                      <Download className="w-6 h-6" />
                    </div>
                    <span className="text-sm font-black text-emerald-950">
                      Download PDF
                    </span>
                    <span className="text-[10.5px] text-amber-900 font-semibold mt-0.5">
                      Official Printable (.pdf)
                    </span>
                  </button>

                  {/* Excel Option Card */}
                  <button
                    type="button"
                    disabled={isExportingArchive}
                    onClick={async () => {
                      try {
                        setIsExportingArchive(true);
                        if (archiveExportModal.formType === 'Form A') {
                          await downloadChedFormAExcel(archiveExportModal.data);
                          if (showToast) showToast('CHED Form 2-A Excel downloaded successfully!', 'success');
                        } else {
                          await downloadChedFormBExcel(archiveExportModal.data, null, archiveExportDept);
                          const componentLabel = archiveExportDept === 'All' ? 'All Components' : archiveExportDept;
                          if (showToast) showToast(`CHED Form B (${componentLabel}) Excel downloaded successfully!`, 'success');
                        }
                        setArchiveExportModal(null);
                      } catch (err) {
                        console.error('Export Excel error:', err);
                        if (showToast) showToast('Failed to generate Excel. Please try again.', 'error');
                      } finally {
                        setIsExportingArchive(false);
                      }
                    }}
                    className="group flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-emerald-300 hover:border-emerald-600 bg-gradient-to-b from-emerald-50/60 to-emerald-100/50 hover:from-emerald-100 hover:to-emerald-200/70 transition-all cursor-pointer shadow-xs active:scale-95 disabled:opacity-50 text-center"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-emerald-700 text-white flex items-center justify-center mb-2.5 shadow-sm group-hover:scale-110 transition-transform">
                      <FileSpreadsheet className="w-6 h-6" />
                    </div>
                    <span className="text-sm font-black text-emerald-950">
                      Download Excel
                    </span>
                    <span className="text-[10.5px] text-emerald-800 font-semibold mt-0.5">
                      Spreadsheet (.xlsx)
                    </span>
                  </button>
                </div>

                {isExportingArchive && (
                  <div className="flex items-center justify-center gap-2 pt-2 text-xs font-bold text-emerald-800 animate-pulse">
                    <div className="w-3.5 h-3.5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
                    <span>Generating file, please wait...</span>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end">
                <button
                  type="button"
                  disabled={isExportingArchive}
                  onClick={() => setArchiveExportModal(null)}
                  className="px-4 py-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 bg-gray-200 hover:bg-gray-300 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Instructor List Modal */}
        {showInstructorList && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setShowInstructorList(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-5 border-b">
                <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                  <Users className="w-5 h-5 text-green-600" />
                  Facilitators, Training Staff &amp; Admin
                </h3>
                <button type="button" onClick={() => setShowInstructorList(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 p-4 space-y-3">
                {allUsers.filter(u => u.role === 'instructor' || u.role === 'admin').length === 0 ? (
                  <p className="text-center text-gray-500 py-8">No users found.</p>
                ) : (
                  allUsers.filter(u => u.role === 'instructor' || u.role === 'admin').map((u) => (
                    <div key={u.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl hover:bg-green-50 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full flex items-center justify-center overflow-hidden border border-emerald-600/30 shadow-xs shrink-0">
                          <img
                            src={getAvatarSrc(u.avatar, u.profilePicture)}
                            alt={u.name || 'User'}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-gray-800">{u.name}</p>
                          <p className="text-xs text-gray-500">{u.role === 'admin' ? 'Admin' : (u.department === 'ROTC' ? 'ROTC Training Staff' : `${u.department} Facilitator`)}</p>
                        </div>
                      </div>
                      {u.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => handleOpenUserChat(u)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 hover:bg-green-700 active:scale-95 text-white rounded-lg text-xs font-medium transition-all shadow-xs cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Message
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Admin Enrollment Timed Schedule Modal */}
        {/* Enrollment Schedule Settings Modal */}
        {scheduleModalOpen && (
          <div className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4 animate-fade-in" onClick={() => setScheduleModalOpen(false)}>
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl sm:max-w-3xl lg:max-w-4xl max-h-[92vh] flex flex-col border border-emerald-100/80 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Enrollment Schedule Settings</h3>
                    <p className="text-emerald-200 text-xs font-medium">Configure portal dates, registration timeline &amp; student announcement</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs sm:text-sm">
                {/* Live Portal Status Banner */}
                <div className={`p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs ${scheduleStatus.isOpen
                    ? 'bg-gradient-to-r from-emerald-50/90 via-emerald-50/50 to-teal-50/70 border-emerald-200/90 text-emerald-950'
                    : 'bg-gradient-to-r from-rose-50/90 via-rose-50/50 to-amber-50/70 border-rose-200/90 text-rose-950'
                  }`}>
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative flex items-center justify-center shrink-0">
                      <span className={`w-3.5 h-3.5 rounded-full ${scheduleStatus.isOpen ? 'bg-emerald-500 animate-ping absolute opacity-75' : 'hidden'}`}></span>
                      <span className={`w-3.5 h-3.5 rounded-full relative ${scheduleStatus.isOpen ? 'bg-emerald-600' : 'bg-rose-600'}`}></span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-xs sm:text-sm font-black tracking-wide uppercase">{scheduleStatus.headline}</p>
                        <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border ${scheduleStatus.isOpen
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-rose-100 text-rose-800 border-rose-300'
                          }`}>
                          {scheduleStatus.isOpen ? 'Portal Live & Open' : 'Portal Locked'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 mt-1 font-medium">{scheduleStatus.subtext}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <span className="text-[11px] font-extrabold uppercase px-3 py-1 bg-white/90 rounded-xl border border-gray-200 text-gray-700 shadow-2xs">
                      Current Mode: <span className="text-emerald-900 font-black">{scheduleConfig.mode || 'AUTO'}</span>
                    </span>
                  </div>
                </div>

                {/* Section 1: Academic Period & Term Settings */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950">
                    1. Academic Period &amp; Term Settings
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="schedule-academic-year" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        Academic Year *
                      </label>
                      <input
                        type="text"
                        id="schedule-academic-year"
                        name="academicYear"
                        value={scheduleConfig.academicYear || ''}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, academicYear: e.target.value }))}
                        placeholder="e.g. 2024-2025"
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="schedule-semester" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        Semester *
                      </label>
                      <select
                        id="schedule-semester"
                        name="semester"
                        value={scheduleConfig.semester || '1st Semester'}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, semester: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm cursor-pointer"
                      >
                        <option value="1st Semester">1st Semester</option>
                        <option value="2nd Semester">2nd Semester</option>
                        <option value="Summer">Summer</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="schedule-portal-mode" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        Portal Mode *
                      </label>
                      <select
                        id="schedule-portal-mode"
                        name="mode"
                        value={scheduleConfig.mode || 'AUTO'}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, mode: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-bold text-xs sm:text-sm text-emerald-900 cursor-pointer"
                      >
                        <option value="AUTO">Automated (Follow Dates &amp; Time)</option>
                        <option value="FORCE_OPEN">Force Open (Always Open)</option>
                        <option value="FORCE_CLOSE">Force Closed (Temporarily Lock)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 2: Registration Timeline & Automated Window */}
                <div className="bg-emerald-50/50 rounded-2xl p-4 sm:p-5 border border-emerald-100/80 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950">
                    2. Registration Timeline &amp; Automated Window
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="schedule-open-at" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Opening Date &amp; Time</span>
                        <span className="text-[10px] text-emerald-700 font-bold lowercase">(optional)</span>
                      </label>
                      <input
                        type="datetime-local"
                        id="schedule-open-at"
                        name="openAt"
                        value={scheduleConfig.openAt || ''}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, openAt: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      />
                      <p className="text-[11px] text-gray-500 mt-1.5">Leave blank to open immediately when set to Auto mode.</p>
                    </div>
                    <div>
                      <label htmlFor="schedule-close-at" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5 flex items-center justify-between">
                        <span>Closing Date &amp; Time (Deadline)</span>
                        <span className="text-[10px] text-emerald-700 font-bold lowercase">(optional)</span>
                      </label>
                      <input
                        type="datetime-local"
                        id="schedule-close-at"
                        name="closeAt"
                        value={scheduleConfig.closeAt || ''}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, closeAt: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm"
                      />
                      <p className="text-[11px] text-gray-500 mt-1.5">Registration closes automatically when this deadline is reached.</p>
                    </div>
                  </div>
                </div>

                {/* Section 3: Public Notice & Applicant Banner Preview */}
                <div className="bg-gray-50/70 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-950">
                    3. Public Notice &amp; Applicant View Preview
                  </h4>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    <div className="space-y-1.5">
                      <label htmlFor="schedule-custom-notice" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        Public Notice to Applicants
                      </label>
                      <textarea
                        id="schedule-custom-notice"
                        rows="3"
                        name="customNotice"
                        value={scheduleConfig.customNotice || ''}
                        onChange={(e) => setScheduleConfig(prev => ({ ...prev, customNotice: e.target.value }))}
                        placeholder="e.g. Online Enrollment for Academic Year 2024-2025 is now open."
                        className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 outline-none font-medium text-xs sm:text-sm resize-none"
                      />
                      <p className="text-[11px] text-gray-500">This notice appears at the top banner of the student online registration page.</p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                        Live Applicant View Preview
                      </label>
                      <div className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 rounded-2xl shadow-sm border border-emerald-800/60 relative overflow-hidden flex flex-col justify-between min-h-[95px]">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-800/80 border border-emerald-700 text-emerald-200">
                            Student Portal Banner
                          </span>
                          <span className="text-[10px] text-amber-300 font-bold">
                            {scheduleConfig.semester || '1st Semester'} • AY {scheduleConfig.academicYear || '2024-2025'}
                          </span>
                        </div>
                        <p className="font-semibold text-emerald-100 text-xs sm:text-sm">
                          {scheduleConfig.customNotice || 'Online Enrollment is now open.'}
                        </p>
                        <div className="mt-2 pt-2 border-t border-emerald-800/50 flex items-center justify-between text-[10px] text-emerald-300 flex-wrap gap-1">
                          <span>Mode: {scheduleConfig.mode || 'AUTO'}</span>
                          <span>
                            {scheduleConfig.closeAt ? `Deadline: ${new Date(scheduleConfig.closeAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'No set closing deadline'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 sm:p-5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(false)}
                  className="px-5 py-2.5 text-gray-600 hover:bg-gray-200 rounded-xl font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleSaveSchedule(scheduleConfig);
                    setScheduleModalOpen(false);
                  }}
                  className="px-6 py-2.5 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-60 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Institutional System Security & Audit Trail Modal */}
        {showAuditLogModal && (
          <div
            className="fixed inset-0 bg-emerald-950/80 backdrop-blur-md flex items-center justify-center z-50 p-2 sm:p-4 animate-fade-in"
            onClick={() => setShowAuditLogModal(false)}
          >
            <div
              className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-emerald-800/40 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 flex items-center justify-between shrink-0 border-b border-emerald-800/60">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-amber-400 shrink-0 shadow-inner">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-black tracking-tight text-white leading-tight">
                      System Security &amp; Audit Trail
                    </h3>
                    <p className="text-emerald-200 text-[10px] sm:text-xs font-medium">
                      Real-time immutable logging of admin logins, student edits, and enrollment authorizations
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={fetchAuditLogs}
                    disabled={loadingAuditLogs}
                    className="p-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-emerald-800/70 hover:bg-emerald-700 text-emerald-100 hover:text-white transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Refresh Logs"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${loadingAuditLogs ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAuditLogModal(false)}
                    className="w-8 h-8 rounded-full bg-emerald-800/80 hover:bg-emerald-700 flex items-center justify-center text-emerald-200 hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Status & Security Metrics Bar */}
              <div className="bg-emerald-50/70 px-4 py-2.5 border-b border-emerald-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="text-gray-600">Admin Account:</span>
                  <strong className="text-emerald-950 font-bold truncate">{user?.email || 'richardbelen99@gmail.com'}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  <span className="text-gray-600">2FA Security:</span>
                  <strong className="text-blue-900 font-bold">Active &amp; Monitored</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                  <span className="text-gray-600">Ledger Status:</span>
                  <strong className="text-emerald-950 font-bold">Immutable (Write-Once)</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-teal-500"></span>
                  <span className="text-gray-600">Total Log Entries:</span>
                  <strong className="text-teal-950 font-bold">{auditLogs.length}</strong>
                </div>
              </div>

              {/* Filter and Search Controls */}
              <div className="p-3 sm:p-4 bg-gray-50 border-b border-gray-200 flex flex-col sm:flex-row gap-2.5 sm:items-center sm:justify-between shrink-0">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Search logs by action, email, detail, or IP..."
                    className="w-full pl-9 pr-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                  {auditSearch && (
                    <button
                      type="button"
                      onClick={() => setAuditSearch('')}
                      className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                  {[
                    { id: 'all', label: 'All Actions' },
                    { id: 'login', label: 'Logins & Auth' },
                    { id: 'grade', label: 'Grades' },
                    { id: 'attendance', label: 'Attendance' },
                    { id: 'enrollment', label: 'Enrollments' },
                    { id: 'student', label: 'Students & Serials' },
                    { id: 'user', label: 'Faculty & Users' },
                    { id: 'report', label: 'Reports' },
                    { id: 'calendar', label: 'Calendar' },
                    { id: 'backup', label: 'Backups & Drive' },
                    { id: 'archive', label: 'Batches' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAuditFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${auditFilter === tab.id
                          ? 'bg-emerald-800 text-white shadow-2xs'
                          : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                        }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Logs Table */}
              <div className="overflow-y-auto flex-1 p-2 sm:p-4">
                {loadingAuditLogs ? (
                  <div className="py-16 text-center text-gray-500 flex flex-col items-center justify-center gap-2">
                    <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
                    <span className="text-xs font-bold text-gray-600">Retrieving audit security logs...</span>
                  </div>
                ) : (() => {
                  const formatAuditDetail = (detail) => {
                    if (!detail) return '—';
                    if (typeof detail !== 'string') return String(detail);
                    const trimmed = detail.trim();
                    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
                      try {
                        const obj = JSON.parse(trimmed);
                        if (obj.name && obj.studentId) {
                          return `${obj.name} (${obj.studentId})${obj.department ? ` • ${obj.department}` : ''}${obj.section ? ` • Sec ${obj.section}` : ''}${obj.serialNumber ? ` • Serial: ${obj.serialNumber}` : ''}${obj.status ? ` • Status: ${obj.status}` : ''}`;
                        }
                        if (obj.action === 'batch_save_grades' || obj.savedCount !== undefined) {
                          return `Saved ${obj.savedCount} student grades • ${obj.semester || ''} ${obj.schoolYear || ''}${obj.department ? ` • ${obj.department}` : ''}`;
                        }
                        if (obj.type === 'gdrive_sync' || obj.type === 'json_download') {
                          return obj.type === 'gdrive_sync' 
                            ? `Google Drive Sync: ${obj.activity || 'Snapshot'}` 
                            : `Downloaded database JSON (${obj.tableCount || 0} tables)`;
                        }
                        if (obj.createdUserId || obj.targetName || (obj.name && obj.email && obj.role)) {
                          return `Staff: ${obj.targetName || obj.name} (${obj.targetEmail || obj.email}) • Role: ${obj.role || 'Instructor'}${obj.department ? ` • Dept: ${obj.department}` : ''}`;
                        }
                        if (obj.title && obj.date) {
                          return `Calendar Event: "${obj.title}" on ${obj.date}${obj.track ? ` • ${obj.track}` : ''}`;
                        }
                        if (obj.archivedYear) {
                          return `Archived Batch: A.Y. ${obj.archivedYear} (${obj.totalStudents || 0} students)${obj.nextBatch ? ` • New Batch: ${obj.nextBatch}` : ''}`;
                        }
                        if (obj.activity && obj.days) {
                          return `Attendance: ${obj.activity} (${obj.days}) • ${obj.savedCount || 0} students credited`;
                        }
                        return Object.entries(obj)
                          .map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
                          .join(' | ');
                      } catch (_) {
                        return detail;
                      }
                    }
                    return detail;
                  };

                  const filtered = auditLogs.filter((log) => {
                    const act = String(log.action || '').toLowerCase();
                    const det = String(log.detail || '').toLowerCase();
                    const uName = String(log.user_name || '').toLowerCase();
                    const uEmail = String(log.user_email || '').toLowerCase();
                    const ip = String(log.ip || '').toLowerCase();
                    const q = auditSearch.toLowerCase().trim();

                    if (auditFilter === 'login' && !act.includes('login') && !act.includes('2fa') && !act.includes('logout') && !act.includes('password')) {
                      return false;
                    } else if (auditFilter === 'grade' && !act.includes('grade')) {
                      return false;
                    } else if (auditFilter === 'serial' && !act.includes('serial')) {
                      return false;
                    } else if (auditFilter === 'student' && !act.includes('student') && !act.includes('serial') && !act.includes('digital_id')) {
                      return false;
                    } else if (auditFilter === 'enrollment' && !act.includes('enroll')) {
                      return false;
                    } else if (auditFilter === 'attendance' && !act.includes('attendance')) {
                      return false;
                    } else if (auditFilter === 'user' && !act.includes('user')) {
                      return false;
                    } else if (auditFilter === 'report' && !act.includes('report')) {
                      return false;
                    } else if (auditFilter === 'calendar' && !act.includes('calendar')) {
                      return false;
                    } else if (auditFilter === 'backup' && !act.includes('backup')) {
                      return false;
                    } else if (auditFilter === 'archive' && !act.includes('archive') && !act.includes('batch')) {
                      return false;
                    } else if (auditFilter !== 'all' && !act.includes(auditFilter)) {
                      return false;
                    }
                    if (q) {
                      return act.includes(q) || det.includes(q) || uName.includes(q) || uEmail.includes(q) || ip.includes(q);
                    }
                    return true;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="py-12 text-center text-gray-400">
                        <Clock className="w-10 h-10 mx-auto text-gray-300 mb-2" />
                        <p className="text-sm font-semibold text-gray-600">No audit log records found</p>
                        <p className="text-xs text-gray-400 mt-1">Actions performed by administrators and faculty are recorded here in real-time.</p>
                      </div>
                    );
                  }

                  return (
                    <div className="overflow-x-auto border border-gray-200 rounded-xl shadow-2xs">
                      <table className="w-full text-left text-[11px] sm:text-xs">
                        <thead className="bg-gray-100 text-gray-700 uppercase tracking-wider font-extrabold text-[10px] border-b border-gray-200">
                          <tr>
                            <th className="py-2.5 px-3">Timestamp</th>
                            <th className="py-2.5 px-3">Action</th>
                            <th className="py-2.5 px-3">User / Actor</th>
                            <th className="py-2.5 px-3">Details</th>
                            <th className="py-2.5 px-3">IP Address</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 font-medium">
                          {filtered.map((log) => {
                            const action = String(log.action || '');
                            let badgeStyle = 'bg-gray-100 text-gray-800 border-gray-200';
                            if (action.includes('login_success') || action.includes('2fa_success')) badgeStyle = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                            else if (action.includes('login_failed') || action.includes('deleted') || action.includes('cleared')) badgeStyle = 'bg-rose-100 text-rose-800 border-rose-300';
                            else if (action.includes('grade')) badgeStyle = 'bg-purple-100 text-purple-800 border-purple-300';
                            else if (action.includes('serial')) badgeStyle = 'bg-indigo-100 text-indigo-800 border-indigo-300';
                            else if (action.includes('student_updated')) badgeStyle = 'bg-sky-100 text-sky-800 border-sky-300';
                            else if (action.includes('student_created') || action.includes('user_created')) badgeStyle = 'bg-cyan-100 text-cyan-800 border-cyan-300';
                            else if (action.includes('approved') || action.includes('enrolled') || action.includes('submitted')) badgeStyle = 'bg-blue-100 text-blue-800 border-blue-300';
                            else if (action.includes('schedule') || action.includes('password') || action.includes('calendar')) badgeStyle = 'bg-amber-100 text-amber-800 border-amber-300';
                            else if (action.includes('attendance')) badgeStyle = 'bg-teal-100 text-teal-800 border-teal-300';
                            else if (action.includes('backup')) badgeStyle = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                            else if (action.includes('archive')) badgeStyle = 'bg-violet-100 text-violet-800 border-violet-300';
                            else if (action.includes('logout')) badgeStyle = 'bg-slate-100 text-slate-800 border-slate-300';

                            return (
                              <tr key={log.id} className="hover:bg-emerald-50/40 transition-colors">
                                <td className="py-2 px-3 whitespace-nowrap text-gray-500 font-mono text-[10.5px]">
                                  {log.created_at ? new Date(log.created_at).toLocaleString() : 'N/A'}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black border uppercase tracking-wider ${badgeStyle}`}>
                                    {log.action}
                                  </span>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <div className="font-bold text-gray-900">{log.user_name || 'System / Student'}</div>
                                  {log.user_email && <div className="text-[10px] text-gray-500 font-mono">{log.user_email}</div>}
                                </td>
                                <td className="py-2 px-3 max-w-xs sm:max-w-md truncate text-gray-800 font-medium text-[11px]" title={log.detail || '—'}>
                                  {formatAuditDetail(log.detail)}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap text-gray-500 font-mono text-[10.5px]">
                                  {log.ip || '127.0.0.1'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>

              {/* Modal Footer */}
              <div className="p-3 sm:p-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between shrink-0">
                <span className="text-[11px] text-gray-500 font-medium">
                  Showing {auditLogs.length} audit entries • Stored securely in database
                </span>
                <button
                  type="button"
                  onClick={() => setShowAuditLogModal(false)}
                  className="px-4 py-1.5 bg-emerald-800 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}

export default AdminDashboard;

