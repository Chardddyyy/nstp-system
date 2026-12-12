import { useAuth } from '../context/AuthContext';
import { archivesAPI, DEFAULT_PAST_BATCHES } from '../services/api';
import Sidebar from '../components/layout/Sidebar';
import AttendanceScannerModal from '../components/AttendanceScannerModal';
import StudentAttendanceMatrixModal from '../components/StudentAttendanceMatrixModal';
import StudentGradesModal from '../components/StudentGradesModal';
import ArchiveStudentsTable from '../components/ArchiveStudentsTable';
import {
  Users, FileText, MessageSquare,
  User, Calendar, Menu, Bell, CheckCircle, AlertCircle, Trash2, X, CheckSquare, Square, TrendingUp, MailOpen,
  Archive, History, FileCheck, RotateCcw, Camera, Shield, ClipboardList, QrCode,
  BarChart3, GraduationCap, Layers, Award, HardDrive
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useState, useEffect, useMemo } from 'react';

import { getAvatarSrc } from '../utils/avatars';
import { isNotificationAllowedForRole } from '../utils/notificationFilter';
import { getPhilippineHolidaysForBatch } from '../data/philippineHolidays';
import { matchesAssignedSection } from '../utils/gradeSection';

const OFFICIAL_PROGRAMS = ['BSIT', 'BSCS', 'BSFAS', 'BSHM', 'BSBA', 'BEED Science', 'BSED'];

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

function InstructorDashboard() {
  const { 
    user, 
    logout, 
    students = [], 
    reports = [], 
    conversations = [], 
    messages = {}, 
    notifications = [], 
    setNotifications,
    deleteNotifications,
    markAllNotificationsRead,
    currentBatch = '2026-2027 1st Semester',
    viewingArchive = false,
    setViewingArchive = () => {},
    archiveViewData = null,
    setArchiveViewData = () => {}
  } = useAuth() || {};
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [selectedNotifications, setSelectedNotifications] = useState([]);
  const [selectedMessages, setSelectedMessages] = useState([]);
  const [showAttendanceScanner, setShowAttendanceScanner] = useState(false);
  const [showAttendanceMatrix, setShowAttendanceMatrix] = useState(false);
  const [showGradesModal, setShowGradesModal] = useState(false);

  // Archives state for instructor
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [showArchiveDetails, setShowArchiveDetails] = useState(false);
  const [archivedYears, setArchivedYears] = useState(() => DEFAULT_PAST_BATCHES);

  const loadArchivedYears = async () => {
    try {
      const data = await archivesAPI.getAll();
      setArchivedYears(Array.isArray(data) && data.length > 0 ? data : DEFAULT_PAST_BATCHES);
    } catch {
      setArchivedYears(DEFAULT_PAST_BATCHES);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'grades' || params.get('grades') === 'true' || params.get('action') === 'grades') {
      setShowGradesModal(true);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (user && user.role === 'instructor') {
        loadArchivedYears();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [user]);

  const handleOpenArchiveModal = () => {
    loadArchivedYears();
    setShowArchiveModal(true);
  };

  const handleViewBatch = (batch) => {
    setShowArchiveModal(false);
    // Strictly filter student and report data to instructor's department only
    const existingStudentData = (batch.data?.studentData || batch.studentData || [])
      .filter(s => s && s.department === user?.department);
    const existingReportData = (batch.data?.reportData || batch.reportData || [])
      .filter(r => r && (r.department === 'All' || r.department === user?.department));
    const existingLetterData = batch.data?.letterData || batch.letterData || [];
    const existingCalendarData = batch.data?.calendarData || batch.calendarData || [];

    setArchiveViewData({
      ...batch,
      studentData: existingStudentData,
      reportData: existingReportData,
      letterData: existingLetterData,
      calendarData: existingCalendarData
    });
    setViewingArchive(true);

    archivesAPI.getByYear(batch.year).then((full) => {
      const sData = (full.studentData || full.data?.studentData || [])
        .filter(s => s && s.department === user?.department);
      const rData = (full.reportData || full.data?.reportData || [])
        .filter(r => r && (r.department === 'All' || r.department === user?.department));
      const lData = full.letterData || full.data?.letterData || [];
      const cData = full.calendarData || full.data?.calendarData || existingCalendarData;
      setArchiveViewData((prev) => ({
        ...prev,
        ...batch,
        studentData: sData,
        reportData: rData,
        letterData: lData,
        calendarData: cData
      }));
    }).catch(() => {});
  };

  const handleBackToCurrent = () => {
    setViewingArchive(false);
    setArchiveViewData(null);
  };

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
  
  // Get instructor's department and assigned section students only (switches to archive batch when viewingArchive is true)
  const myStudents = useMemo(() => {
    const list = (viewingArchive && archiveViewData?.studentData)
      ? (archiveViewData.studentData || [])
      : (students || []);

    return list.filter(s => {
      if (!s || s.department !== user?.department) return false;
      if (user?.assigned_section && !matchesAssignedSection(s.nstp_section || s.section || '', user.assigned_section)) {
        return false;
      }
      return true;
    });
  }, [viewingArchive, archiveViewData, students, user?.department, user?.assigned_section]);

  const myReports = useMemo(() => {
    let list = [];
    if (viewingArchive && archiveViewData?.reportData) {
      list = (archiveViewData.reportData || []).filter(r => r && (r.department === 'All' || r.department === user?.department));
    } else {
      list = (reports || []).filter(r => r && (r.department === 'All' || r.department === user?.department));
    }
    // Always sort newest assignments on top so instructors immediately see new reports from Admin
    return [...list].sort((a, b) => {
      const timeA = new Date(a.created_at || a.createdAt || a.dueDate || a.due_date || 0).getTime() || (Number(a.id) || 0);
      const timeB = new Date(b.created_at || b.createdAt || b.dueDate || b.due_date || 0).getTime() || (Number(b.id) || 0);
      return timeB - timeA;
    });
  }, [viewingArchive, archiveViewData, reports, user?.department]);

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
      } catch {}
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
      } catch {}
    }
    return Math.max(notifCount, storeCount);
  }, [messageNotifications, messages, conversations, user, readTick]);

  // Instructor-specific Program Distribution Analytics
  const [barChartMode, setBarChartMode] = useState('vertical'); // 'vertical' | 'horizontal'
  const instructorDept = (user?.department || 'CWTS').toUpperCase();

  const instructorProgramStats = useMemo(() => {
    const progMap = {};
    OFFICIAL_PROGRAMS.forEach(p => {
      progMap[p] = { program: p, count: 0, male: 0, female: 0, sections: new Set() };
    });

    (myStudents || []).forEach(s => {
      const prog = getStudentProgram(s);
      if (!progMap[prog]) {
        progMap[prog] = { program: prog, count: 0, male: 0, female: 0, sections: new Set() };
      }
      progMap[prog].count += 1;
      const g = String(s.gender || s.sex || '').toUpperCase();
      if (g.startsWith('M')) progMap[prog].male += 1;
      else if (g.startsWith('F')) progMap[prog].female += 1;
      if (s.section) progMap[prog].sections.add(s.section);
    });

    return Object.values(progMap)
      .map(p => ({ ...p, sectionCount: p.sections.size }))
      .filter(p => p.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [myStudents]);

  const maxInstructorProgramCount = useMemo(() => {
    if (instructorProgramStats.length === 0) return 1;
    return Math.max(...instructorProgramStats.map(p => p.count), 1);
  }, [instructorProgramStats]);

  const topInstructorProgram = instructorProgramStats[0] || null;

  // Check if user is loaded - after all hooks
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
    setSelectedNotifications(function(prev) {
      const has = prev.some(function(nId) { return notificationIdsMatch(nId, id); });
      if (has) {
        return prev.filter(function(nId) { return !notificationIdsMatch(nId, id); });
      }
      return prev.concat([id]);
    });
  }

  function handleSelectMessage(id) {
    setSelectedMessages(function(prev) {
      const has = prev.some(function(nId) { return notificationIdsMatch(nId, id); });
      if (has) {
        return prev.filter(function(nId) { return !notificationIdsMatch(nId, id); });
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
    setSelectedNotifications(function(prev) {
      const allSelected = list.length > 0 && list.every(function(n) {
        return prev.some(function(sid) { return notificationIdsMatch(sid, n.id); });
      });
      if (allSelected) return [];
      return list.map(function(n) { return n.id; });
    });
  }

  function handleSelectAllMessages(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const list = messageNotifications;
    setSelectedMessages(function(prev) {
      const allSelected = list.length > 0 && list.every(function(n) {
        return prev.some(function(sid) { return notificationIdsMatch(sid, n.id); });
      });
      if (allSelected) return [];
      return list.map(function(n) { return n.id; });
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
      const selectedSet = new Set(selectedNotifications.map(function(id) { return String(id); }));
      setNotifications(function(prev) {
        return (prev || []).filter(function(n) {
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
      const selectedSet = new Set(selectedMessages.map(function(id) { return String(id); }));
      setNotifications(function(prev) {
        return (prev || []).filter(function(n) {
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
      setNotifications(function(prev) {
        return (prev || []).filter(function(n) {
          return !notificationIdsMatch(n.id, id);
        });
      });
    }
    setSelectedNotifications(function(prev) {
      return prev.filter(function(sid) { return !notificationIdsMatch(sid, id); });
    });
    setSelectedMessages(function(prev) {
      return prev.filter(function(sid) { return !notificationIdsMatch(sid, id); });
    });
  }

  function handleMarkAllRead(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const targets = selectedNotifications.length > 0 ? selectedNotifications : activeBellNotifications.map(n => n.id);
    if (markAllNotificationsRead) {
      markAllNotificationsRead(targets.length > 0 ? targets : null);
    } else {
      const targetSet = new Set(targets.map(id => String(id)));
      setNotifications(function(prev) {
        return (prev || []).map(function(n) {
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
      setNotifications(function(prev) {
        return (prev || []).map(function(n) {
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
      setNotifications(function(prev) {
        return (prev || []).map(function(n) {
          return notificationIdsMatch(n.id, id) ? { ...n, read: true } : n;
        });
      });
    }
  }

  // Handle notification click
  function handleNotificationItemClick(notification) {
    if (!notification) return;
    // Mark as read persistently
    if (markAllNotificationsRead) {
      markAllNotificationsRead([notification.id]);
    } else {
      const newNotifications = notifications.map(n => {
        if (n.id === notification.id) {
          return { ...n, read: true };
        }
        return n;
      });
      setNotifications(newNotifications);
    }
    setShowNotifications(false);
    setSelectedNotifications([]);
    
    // Navigate based on type with deep-link query
    if (notification.type === 'student' || notification.type === 'grade') {
      const q = notification.studentName ? `?search=${encodeURIComponent(notification.studentName)}` : '';
      navigate(`/students${q}`);
    } else if (notification.type === 'report') {
      const q = notification.reportId ? `?reportId=${notification.reportId}` : (notification.reportTitle ? `?search=${encodeURIComponent(notification.reportTitle)}` : '');
      navigate(`/reports${q}`);
    } else if (notification.type === 'message') {
      const q = notification.conversationId ? `?convId=${notification.conversationId}` : '';
      navigate(`/chat${q}`);
    } else if (notification.link && notification.link !== '#') {
      navigate(notification.link);
    }
    
    setShowNotifications(false);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };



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



  const pendingReports = myReports.filter(r => !(r.submissions && r.submissions.some(sub => sub && sub.instructor === user?.name)));

  // Count unread messages across all conversations
  const readConversations = (() => {
    try {
      const key = user?.id ? `nstp_read_conversations_${user.id}` : 'nstp_read_conversations';
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch { return {}; }
  })();

  const pendingMessages = (conversations || []).reduce((total, conv) => {
    if (!conv) return total;
    const lastMsgTime = conv.last_message_time ? new Date(conv.last_message_time).getTime() : 0;
    const lastReadTime = readConversations[conv.id] ? new Date(readConversations[conv.id]).getTime() : 0;
    const isOwn = conv.last_sender_id && (String(conv.last_sender_id) === String(user?.id) || Number(conv.last_sender_id) === Number(user?.id));
    if (!isOwn && lastMsgTime > lastReadTime) {
      return total + 1;
    }
    return total;
  }, 0);

  // Statistics based on instructor's students
  const stats = {
    totalStudents: myStudents.length,
    pendingMessages,
    pendingReports: pendingReports.length,
    completedHours: myStudents.reduce((acc, s) => acc + (parseInt(s.hours) || 0), 0),
  };

  // Get recent students and reports
  const recentStudents = myStudents.slice(0, 5);
  const recentReports = myReports.slice(0, 5);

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
        {/* Previous Report Header - Show when viewing archive (Exact matching Admin design) */}
        {viewingArchive && archiveViewData && (
          <div className="bg-amber-500/10 border border-amber-400/40 rounded-2xl sm:rounded-3xl p-3 sm:p-5 mb-3 sm:mb-6 backdrop-blur-md shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-700 shrink-0 border border-amber-400/50">
                  <Archive className="w-4 h-4 sm:w-5 sm:h-5 text-amber-800" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-lg font-black text-amber-950 truncate">
                    Viewing Archive: Batch {archiveViewData.year} ({user?.department})
                  </h2>
                  <p className="text-[11px] sm:text-xs text-amber-800/90 font-medium truncate">
                    Historical records preserved for your {user?.department} students.
                  </p>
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

        {/* Hero Header - Unified CvSU Naic Aesthetics */}
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white rounded-2xl sm:rounded-3xl p-2.5 sm:p-5 shadow-xl border border-emerald-800/40 relative mb-3 sm:mb-6 w-full">
          <div className="flex flex-row items-center justify-between gap-1.5 sm:gap-3 relative z-10 w-full">
            <div className="flex items-center space-x-1.5 sm:space-x-3.5 min-w-0 flex-1">
              <button type="button"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="p-2 sm:p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 hover:text-white rounded-xl shrink-0 transition-colors cursor-pointer active:scale-95 shadow-xs"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="w-8 h-8 sm:w-11 sm:h-11 flex items-center justify-center shrink-0">
                <img src={`${import.meta.env.BASE_URL}cvsu.png`} alt="CvSU Logo" className="w-full h-full object-contain filter drop-shadow-md scale-105" />
              </div>

              <div className="min-w-0 flex-1 overflow-hidden">
                <h2 className="text-xs sm:text-lg lg:text-xl font-black tracking-tight text-white leading-tight truncate">
                  {viewingArchive ? `Batch ${archiveViewData?.year} (${user?.department})` : (
                    <>
                      <span className="hidden sm:inline">
                        {user?.department === 'ROTC' ? 'ROTC Training Staff Portal' : `${user?.department} Facilitator Portal`}
                      </span>
                      <span className="sm:hidden">{user?.department} Portal</span>
                    </>
                  )}
                </h2>
                <p className="text-emerald-200 text-[9.5px] xs:text-[10.5px] sm:text-xs lg:text-sm font-medium truncate mt-0.5 max-w-full flex items-center gap-1.5 flex-wrap">
                  <span>{viewingArchive ? `Archived Records • ${user?.department} Department` : `Welcome, ${user?.name || (user?.department === 'ROTC' ? 'Training Staff' : 'Facilitator')} 👋`}</span>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400 text-emerald-950 shadow-2xs">
                    {!user?.assigned_section || user.assigned_section === 'All' ? 'All Sections' : `Sec: ${user.assigned_section}`}
                  </span>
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
                
                {/* System Notification Dropdown */}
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
                          title={selectedNotifications.length === activeBellNotifications.length && activeBellNotifications.length > 0 ? 'Deselect all' : 'Select all'}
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
                        activeBellNotifications.map((notification, idx) => {
                          const isMsg = isMessageNotification(notification);
                          return (
                          <div
                            key={notification.id ? `notif-${notification.id}` : `notif-${idx}`}
                            className={`p-2 sm:p-2.5 transition-colors flex items-start space-x-1.5 sm:space-x-2 ${
                              !notification.read ? 'bg-emerald-50/60 font-semibold' : 'hover:bg-gray-50'
                            }`}
                          >
                            <button type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectNotification(notification.id);
                              }}
                              className="mt-0.5 shrink-0 text-gray-400 hover:text-emerald-600 cursor-pointer"
                            >
                              {selectedNotifications.some(sid => notificationIdsMatch(sid, notification.id)) ? (
                                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                              ) : (
                                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-300" />
                              )}
                            </button>
                            <div
                              className="flex-1 cursor-pointer min-w-0"
                              onClick={() => handleNotificationItemClick(notification)}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <h4 className={`text-[11px] sm:text-xs font-bold truncate flex items-center gap-1.5 ${notification.read ? 'text-gray-700' : 'text-gray-900'}`}>
                                  {notification.type === 'enrollment' && <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                  {notification.type === 'report' && <ClipboardList className="w-3.5 h-3.5 text-purple-600 shrink-0" />}
                                  {notification.type === 'calendar' && <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                                  {notification.type === 'student' && <Users className="w-3.5 h-3.5 text-teal-600 shrink-0" />}
                                  {notification.type === 'attendance' && <QrCode className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                                  {(notification.type === 'system' || !notification.type) && !isMsg && <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                                  {isMsg && <MessageSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                                  <span className="truncate">{notification.title}</span>
                                </h4>
                                <div className="flex items-center gap-1 shrink-0">
                                  {!notification.read && (
                                    <button type="button"
                                      onClick={(e) => handleMarkOneRead(e, notification.id)}
                                      className="text-emerald-600 hover:text-emerald-700 transition-colors p-0.5"
                                      title="Mark as read"
                                    >
                                      <MailOpen className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button type="button"
                                    onClick={(e) => handleDeleteOne(e, notification.id)}
                                    className="text-gray-400 hover:text-rose-600 transition-colors p-0.5"
                                    title="Delete notification"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                  <span className="text-[9px] sm:text-[10px] text-gray-400 font-medium">{notification.time}</span>
                                </div>
                              </div>
                              <p className={`text-[10px] sm:text-xs mt-0.5 line-clamp-1 sm:line-clamp-2 ${notification.read ? 'text-gray-500 font-normal' : 'text-gray-700 font-medium'}`}>
                                {notification.message}
                              </p>
                            </div>
                          </div>
                        );})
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
                          title={selectedMessages.length === (messageNotifications || []).length && messageNotifications.length > 0 ? 'Deselect all' : 'Select all'}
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
                        messageNotifications.map((notification, idx) => (
                          <div
                            key={notification.id ? `msg-${notification.id}` : `msg-${idx}`}
                            className={`p-2 sm:p-2.5 transition-colors flex items-start space-x-1.5 sm:space-x-2 ${
                              !notification.read ? 'bg-emerald-50/60 font-semibold' : 'hover:bg-gray-50'
                            }`}
                          >
                            <button type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectMessage(notification.id);
                              }}
                              className="mt-0.5 shrink-0 text-gray-400 hover:text-emerald-600 cursor-pointer"
                            >
                              {selectedMessages.some(sid => notificationIdsMatch(sid, notification.id)) ? (
                                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600" />
                              ) : (
                                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-300" />
                              )}
                            </button>
                            <div
                              className="flex-1 cursor-pointer min-w-0"
                              onClick={() => {
                                handleMarkOneRead(null, notification.id);
                                setShowMessages(false);
                                if (notification.conversationId) {
                                  navigate(`/chat?convId=${notification.conversationId}`);
                                } else {
                                  navigate('/chat');
                                }
                              }}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <h4 className={`text-[11px] sm:text-xs font-bold truncate ${notification.read ? 'text-gray-700' : 'text-gray-900'}`}>
                                    {notification.senderName || 'Instructor'}
                                  </h4>
                                  {(notification.isGroup || (notification.conversationId && String(notification.conversationId).startsWith('group-'))) ? (
                                    <span className="shrink-0 text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold border border-emerald-200">
                                      👥 {notification.groupName || 'All Instructors'}
                                    </span>
                                  ) : (
                                    <span className="shrink-0 text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                                      Direct
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {!notification.read && (
                                    <button type="button"
                                      onClick={(e) => handleMarkOneRead(e, notification.id)}
                                      className="text-emerald-600 hover:text-emerald-700 transition-colors p-0.5"
                                      title="Mark as read"
                                    >
                                      <MailOpen className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button type="button"
                                    onClick={(e) => handleDeleteOne(e, notification.id)}
                                    className="text-gray-400 hover:text-rose-600 transition-colors p-0.5"
                                    title="Delete message notification"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                  <span className="text-[9px] sm:text-[10px] text-gray-400 font-medium">{notification.time}</span>
                                </div>
                              </div>
                              <p className={`text-[10px] sm:text-xs mt-0.5 line-clamp-1 sm:line-clamp-2 ${notification.read ? 'text-gray-500 font-normal' : 'text-gray-700 font-medium'}`}>
                                {notification.message}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Profile Avatar Button */}
              <Link 
                to="/profile" 
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full ring-2 ring-emerald-400/80 hover:ring-amber-300 shadow-md hover:shadow-lg transition-all duration-200 cursor-pointer shrink-0 overflow-hidden active:scale-95 hover:scale-105 p-0 flex items-center justify-center bg-emerald-900/60"
                title={`View Profile (${user?.name || (user?.department === 'ROTC' ? 'Training Staff' : 'Facilitator')})`}
                aria-label="View Profile"
              >
                {getUserAvatar()}
              </Link>
            </div>
          </div>
        </div>

        {/* ── Attendance QR Scanner Action Banner (Hidden when viewing past archives) ── */}
        {!viewingArchive && (
          <div className="bg-white rounded-xl sm:rounded-3xl p-2.5 sm:p-4 shadow-sm border border-emerald-100/90 mb-3 sm:mb-6 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 w-full sm:w-auto">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-800 text-white flex items-center justify-center shadow-xs sm:shadow-md shrink-0">
                <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-xs sm:text-sm text-slate-900 leading-tight">Field Attendance &amp; Grading Tools</h3>
                <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Quick QR token scanner, attendance matrix, &amp; student semester grades encoding</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:gap-2 w-full sm:w-auto shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => setShowAttendanceScanner(true)}
                className="inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-emerald-700 to-teal-800 hover:from-emerald-800 text-white font-bold text-[10.5px] sm:text-xs rounded-lg sm:rounded-xl shadow-xs active:scale-95 transition-all cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-200" />
                <span>Live QR Scanner</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAttendanceMatrix(true)}
                className="inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-blue-700 to-indigo-800 hover:from-blue-800 text-white font-bold text-[10.5px] sm:text-xs rounded-lg sm:rounded-xl shadow-xs active:scale-95 transition-all cursor-pointer border border-blue-600/50 whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-200" />
                <span>Attendance Matrix</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGradesModal(true)}
                className="inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-amber-600 via-amber-700 to-yellow-700 hover:from-amber-700 hover:to-yellow-800 text-white font-bold text-[10.5px] sm:text-xs rounded-lg sm:rounded-xl shadow-xs active:scale-95 transition-all cursor-pointer border border-amber-500/50 whitespace-nowrap"
              >
                <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-200" />
                <span>Input Grades</span>
              </button>

              <a
                href="https://drive.google.com/drive/u/3/folders/1guX6NbrH7GcB9xNOsSJxMMlVk4Ifulmv"
                target="_blank"
                rel="noopener noreferrer"
                title="Open Official Google Drive Repository"
                className="inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-emerald-950 to-teal-950 hover:from-emerald-900 text-emerald-100 hover:text-white font-bold text-[10.5px] sm:text-xs rounded-lg sm:rounded-xl shadow-xs active:scale-95 transition-all cursor-pointer border border-emerald-700/60 whitespace-nowrap"
              >
                <HardDrive className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300" />
                <span>Google Drive</span>
              </a>
            </div>
          </div>
        )}

        {/* Quick Stat Cards Grid (3 Clean Cards - Side by Side on Mobile) */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-4 mb-3 sm:mb-6">
          <div
            className="bg-gradient-to-r from-emerald-700 to-green-800 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between min-w-0"
            onClick={() => navigate('/students')}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <Users className="w-3 h-3 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-emerald-100 text-[7.5px] xs:text-[9px] sm:text-xs font-bold uppercase tracking-wider truncate">Students</p>
                  <p className="text-[11px] xs:text-xs sm:text-xl font-black text-white leading-tight mt-0.5">{stats.totalStudents} <span className="text-[8px] font-normal hidden sm:inline">Active</span></p>
                </div>
              </div>
              <span className="hidden xs:inline-block text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-emerald-800 font-semibold transition-all shrink-0">View &rarr;</span>
            </div>
          </div>

          <div
            className="bg-gradient-to-r from-blue-600 to-indigo-700 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between min-w-0"
            onClick={() => navigate('/chat')}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <MessageSquare className="w-3 h-3 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-blue-100 text-[7.5px] xs:text-[9px] sm:text-xs font-bold uppercase tracking-wider truncate">Messages</p>
                  <p className="text-[11px] xs:text-xs sm:text-xl font-black text-white leading-tight mt-0.5">{stats.pendingMessages} <span className="text-[8px] font-normal hidden sm:inline">Unread</span></p>
                </div>
              </div>
              <span className="hidden xs:inline-block text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-blue-800 font-semibold transition-all shrink-0">Open &rarr;</span>
            </div>
          </div>

          <div
            className="bg-gradient-to-r from-amber-600 to-yellow-600 p-2 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs text-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 group flex flex-col justify-between min-w-0"
            onClick={() => navigate('/reports')}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0">
                <div className="w-6 h-6 sm:w-10 sm:h-10 bg-white/20 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0">
                  <FileText className="w-3 h-3 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-amber-100 text-[7.5px] xs:text-[9px] sm:text-xs font-bold uppercase tracking-wider truncate">Reports</p>
                  <p className="text-[11px] xs:text-xs sm:text-xl font-black text-white leading-tight mt-0.5">{stats.pendingReports} <span className="text-[8px] font-normal hidden sm:inline">Pending</span></p>
                </div>
              </div>
              <span className="hidden xs:inline-block text-[7px] sm:text-xs bg-white/20 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full group-hover:bg-white group-hover:text-amber-800 font-semibold transition-all shrink-0">Review &rarr;</span>
            </div>
          </div>
        </div>

        {/* ── DEPARTMENT PROGRAM ANALYTICS & BAR GRAPH (Instructor-Specific) ── */}
        <div className="bg-white rounded-2xl sm:rounded-3xl shadow-md border border-emerald-100/80 p-3.5 sm:p-6 mb-3 sm:mb-6 space-y-4">
          {/* Header & Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
            <div className="flex items-center space-x-3 min-w-0">
              <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center text-white shadow-xs shrink-0 ${
                instructorDept === 'ROTC' 
                  ? 'bg-gradient-to-br from-rose-600 to-red-800' 
                  : instructorDept === 'LTS' 
                    ? 'bg-gradient-to-br from-purple-600 to-indigo-800' 
                    : 'bg-gradient-to-br from-emerald-600 to-teal-800'
              }`}>
                <GraduationCap className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-lg font-black text-slate-900 tracking-tight">
                    {instructorDept} Program Distribution &amp; Analytics
                  </h3>
                  <span className={`text-[10px] sm:text-xs font-black uppercase px-2 py-0.5 rounded-full border shadow-2xs ${
                    instructorDept === 'ROTC' 
                      ? 'bg-rose-100 text-rose-900 border-rose-300' 
                      : instructorDept === 'LTS' 
                        ? 'bg-purple-100 text-purple-900 border-purple-300' 
                        : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                  }`}>
                    {instructorDept} Component Only
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate mt-0.5">
                  Academic degree programs representation for your {instructorDept} students ({myStudents.length} total)
                </p>
              </div>
            </div>

            {/* View Mode Toggle: Vertical Bar vs Horizontal Cards */}
            <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setBarChartMode('vertical')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                  barChartMode === 'vertical'
                    ? (instructorDept === 'ROTC' ? 'bg-rose-700 text-white shadow-xs' : instructorDept === 'LTS' ? 'bg-purple-700 text-white shadow-xs' : 'bg-emerald-700 text-white shadow-xs')
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
                title="Column Bar Chart View"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Vertical Graph</span>
              </button>
              <button
                type="button"
                onClick={() => setBarChartMode('horizontal')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                  barChartMode === 'horizontal'
                    ? (instructorDept === 'ROTC' ? 'bg-rose-700 text-white shadow-xs' : instructorDept === 'LTS' ? 'bg-purple-700 text-white shadow-xs' : 'bg-emerald-700 text-white shadow-xs')
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
                title="Horizontal Breakdown View"
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Program Cards</span>
              </button>
            </div>
          </div>

          {/* Metric Highlights Pill Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-2.5 sm:p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Assigned Component</span>
              <span className="text-xs sm:text-base font-black text-slate-900 mt-0.5 block flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${instructorDept === 'ROTC' ? 'bg-rose-500' : instructorDept === 'LTS' ? 'bg-purple-500' : 'bg-emerald-500'}`} />
                {instructorDept}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-2.5 sm:p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Enrolled</span>
              <span className="text-xs sm:text-base font-black text-slate-900 mt-0.5 block">
                {myStudents.length} <span className="text-[10px] text-slate-500 font-semibold">Students</span>
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-2.5 sm:p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Top Program</span>
              <span className="text-xs sm:text-base font-black text-slate-900 mt-0.5 block truncate">
                {topInstructorProgram ? `${topInstructorProgram.program} (${topInstructorProgram.count})` : 'None'}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-2.5 sm:p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Programs Handled</span>
              <span className="text-xs sm:text-base font-black text-slate-900 mt-0.5 block">
                {instructorProgramStats.length} <span className="text-[10px] text-slate-500 font-semibold">Courses</span>
              </span>
            </div>
          </div>

          {/* Quick-Filter Program Pills */}
          {instructorProgramStats.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
                <span>Programs:</span>
              </span>
              {instructorProgramStats.map((item, idx) => (
                <button
                  key={item.program ? `prog-btn-${item.program}` : `prog-btn-${idx}`}
                  type="button"
                  onClick={() => navigate(`/students?course=${encodeURIComponent(item.program)}`)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black transition-all cursor-pointer border active:scale-95 shadow-2xs ${
                    instructorDept === 'ROTC'
                      ? 'bg-rose-50/80 hover:bg-rose-100 text-rose-950 border-rose-200/80 hover:border-rose-300'
                      : instructorDept === 'LTS'
                        ? 'bg-purple-50/80 hover:bg-purple-100 text-purple-950 border-purple-200/80 hover:border-purple-300'
                        : 'bg-emerald-50/80 hover:bg-emerald-100 text-emerald-950 border-emerald-200/80 hover:border-emerald-300'
                  }`}
                  title={`View ${item.program} students in Student Management (${item.count} total)`}
                >
                  <span>{item.program}</span>
                  <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-extrabold ${
                    instructorDept === 'ROTC' 
                      ? 'bg-rose-200/80 text-rose-900' 
                      : instructorDept === 'LTS' 
                        ? 'bg-purple-200/80 text-purple-900' 
                        : 'bg-emerald-200/80 text-emerald-900'
                  }`}>
                    {item.count}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* ── BAR GRAPH VISUALIZATION ── */}
          {instructorProgramStats.length === 0 ? (
            <div className="py-10 text-center text-slate-400 bg-slate-50/80 rounded-2xl border border-slate-200/80">
              <GraduationCap className="w-10 h-10 mx-auto mb-2 text-slate-300" />
              <p className="font-bold text-sm text-slate-600">No students currently enrolled in {instructorDept}</p>
              <p className="text-xs text-slate-400 mt-0.5">Program distribution analytics will automatically appear once students enroll or are assigned.</p>
            </div>
          ) : barChartMode === 'vertical' ? (
            /* Vertical Column Graph with Gridlines */
            <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3 sm:p-5 shadow-2xs">
              {(() => {
                const maxVal = maxInstructorProgramCount;
                const minWidth = Math.max(500, instructorProgramStats.length * 96);
                return (
                  <div className="w-full">
                    <div className="w-full overflow-x-auto pb-2 scrollbar-thin">
                      <div style={{ minWidth: `${minWidth}px` }}>
                        <div className="relative h-60 sm:h-64 w-full flex">
                          {/* Y-Axis Reference Scale */}
                          <div className="w-8 sm:w-10 flex flex-col justify-between text-right pr-2 text-[10px] font-mono font-bold text-slate-400 pb-7 select-none">
                            <span>{maxVal}</span>
                            <span>{Math.round(maxVal * 0.75)}</span>
                            <span>{Math.round(maxVal * 0.5)}</span>
                            <span>{Math.round(maxVal * 0.25)}</span>
                            <span>0</span>
                          </div>

                          {/* Main Bar Plot Area */}
                          <div className="relative flex-1 flex flex-col justify-between pb-7">
                            {/* Gridlines */}
                            <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-7 opacity-50">
                              <div className="border-b border-dashed border-slate-200 w-full" />
                              <div className="border-b border-dashed border-slate-200 w-full" />
                              <div className="border-b border-dashed border-slate-200 w-full" />
                              <div className="border-b border-dashed border-slate-200 w-full" />
                              <div className="border-b border-slate-300 w-full" />
                            </div>

                            {/* Columns Container */}
                            <div className="relative h-full flex items-end justify-around px-2 z-10 gap-2 sm:gap-4">
                              {instructorProgramStats.map((item, idx) => {
                                const heightPercent = maxVal > 0 ? Math.max(12, Math.round((item.count / maxVal) * 100)) : 12;
                                const sharePercent = myStudents.length > 0 ? Math.round((item.count / myStudents.length) * 100) : 0;
                                return (
                                  <div
                                    key={item.program ? `bar-${item.program}` : `bar-${idx}`}
                                    onClick={() => navigate(`/students?course=${encodeURIComponent(item.program)}`)}
                                    className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer max-w-[80px]"
                                    title={`Click to view ${item.program}: ${item.count} students (${sharePercent}% of ${instructorDept})`}
                                  >
                                    {/* Count Badge on Top */}
                                    <span className="text-[11px] font-black font-mono text-slate-800 mb-1 group-hover:scale-110 group-hover:text-emerald-800 transition-all">
                                      {item.count}
                                    </span>

                                    {/* Pillar Bar with Gradient */}
                                    <div className="w-full bg-slate-200/60 rounded-t-xl overflow-hidden flex items-end h-full">
                                      <div
                                        style={{ height: `${heightPercent}%` }}
                                        className={`w-full rounded-t-xl transition-all duration-500 shadow-sm group-hover:brightness-110 ${
                                          instructorDept === 'ROTC'
                                            ? 'bg-gradient-to-t from-red-700 via-rose-600 to-rose-400'
                                            : instructorDept === 'LTS'
                                              ? 'bg-gradient-to-t from-indigo-800 via-purple-600 to-purple-400'
                                              : 'bg-gradient-to-t from-emerald-800 via-emerald-600 to-teal-400'
                                        }`}
                                      />
                                    </div>

                                    {/* Bottom Program Label */}
                                    <div className="mt-2 text-center select-none">
                                      <p className="text-[11px] font-black text-slate-800 group-hover:underline leading-tight">
                                        {item.program}
                                      </p>
                                      <p className="text-[9px] font-bold text-slate-400">
                                        {sharePercent}%
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            /* Horizontal Program Progress Cards */
            <div className="space-y-2.5">
              {instructorProgramStats.map((item, idx) => {
                const maxVal = maxInstructorProgramCount;
                const barWidth = maxVal > 0 ? Math.max(8, Math.round((item.count / maxVal) * 100)) : 8;
                const sharePercent = myStudents.length > 0 ? Math.round((item.count / myStudents.length) * 100) : 0;
                return (
                  <div
                    key={item.program ? `prog-card-${item.program}` : `prog-card-${idx}`}
                    className="p-3 sm:p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 hover:border-emerald-300 hover:bg-emerald-50/20 transition-all flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-black text-slate-900">{item.program}</span>
                        <span className="text-[10px] font-bold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                          {sharePercent}% of {instructorDept}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs font-mono">
                          {item.count} {item.count === 1 ? 'student' : 'students'}
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate(`/students?course=${encodeURIComponent(item.program)}`)}
                          className={`text-[11px] font-extrabold px-3 py-1 rounded-lg transition-all cursor-pointer shadow-2xs active:scale-95 ${
                            instructorDept === 'ROTC'
                              ? 'bg-rose-100 hover:bg-rose-200 text-rose-900'
                              : instructorDept === 'LTS'
                                ? 'bg-purple-100 hover:bg-purple-200 text-purple-900'
                                : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900'
                          }`}
                        >
                          View Students &rarr;
                        </button>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full bg-slate-200/70 rounded-full h-3 overflow-hidden flex items-center">
                      <div
                        style={{ width: `${barWidth}%` }}
                        className={`h-full rounded-full transition-all duration-500 ${
                          instructorDept === 'ROTC'
                            ? 'bg-rose-600'
                            : instructorDept === 'LTS'
                              ? 'bg-purple-600'
                              : 'bg-emerald-600'
                        }`}
                      />
                    </div>

                    {/* Sub-metrics: Section breakdown */}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-medium">
                      <span>{item.sectionCount > 0 ? `${item.sectionCount} Section${item.sectionCount > 1 ? 's' : ''}` : 'All Sections'}</span>
                      <span>{item.male > 0 ? `${item.male} Male` : ''} {item.male > 0 && item.female > 0 ? '•' : ''} {item.female > 0 ? `${item.female} Female` : ''}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Content Section Cards Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-6">
          {/* My Students Card */}
          <div className="bg-white rounded-2xl shadow-md border border-emerald-100/60 p-3 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-gray-100">
              <h3 className="text-xs sm:text-base font-extrabold text-gray-900 flex items-center min-w-0 truncate mr-1">
                <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs sm:text-sm mr-1.5 sm:mr-2 shadow-2xs shrink-0">
                  🎓
                </div>
                <span className="truncate">My {user?.department || ''} Students</span>
              </h3>
              <Link to="/students" className="text-emerald-700 hover:text-emerald-800 text-[11px] sm:text-xs font-extrabold flex items-center gap-1 active:scale-95 transition-all shrink-0">
                <span>View All</span>
                <span>&rarr;</span>
              </Link>
            </div>
            <div className="space-y-2">
              {recentStudents.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No enrolled students assigned yet.</p>
              ) : (
                recentStudents.map((student, idx) => (
                  <div key={student.id || student.studentId || `student-${idx}`} className="flex items-center justify-between p-2 sm:p-3 bg-gray-50/80 hover:bg-emerald-50/40 rounded-xl border border-gray-200/60 transition-all group">
                    <div className="flex items-center space-x-2 min-w-0">
                      <div className="w-7 h-7 sm:w-9 sm:h-9 bg-emerald-100 text-emerald-800 rounded-xl flex items-center justify-center font-bold text-xs shrink-0">
                        {(student.name || 'S').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-extrabold text-xs text-gray-900 truncate group-hover:text-emerald-800 transition-colors">{student.name}</p>
                        <p className="text-[10px] text-gray-500 font-medium truncate">{student.studentId} • {student.program || 'NSTP'}</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recent Reports Card */}
          <div className="bg-white rounded-2xl shadow-md border border-emerald-100/60 p-3 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-gray-100">
              <h3 className="text-xs sm:text-base font-extrabold text-gray-900 flex items-center min-w-0 truncate mr-1">
                <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-xs sm:text-sm mr-1.5 sm:mr-2 shadow-2xs shrink-0">
                  📄
                </div>
                <span className="truncate">Recent Department Reports</span>
              </h3>
              <Link to="/reports" className="text-amber-800 hover:text-amber-900 text-[11px] sm:text-xs font-extrabold flex items-center gap-1 active:scale-95 transition-all shrink-0">
                <span>Open Reports</span>
                <span>&rarr;</span>
              </Link>
            </div>
            <div className="space-y-2.5">
              {recentReports.length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No recent report submissions.</p>
              ) : (
                recentReports.map((report, idx) => (
                  <div key={report.id || report._id || `report-${idx}`} className="p-2.5 sm:p-3 bg-gray-50/80 hover:bg-amber-50/40 rounded-xl border border-gray-200/60 transition-all group">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="font-extrabold text-xs sm:text-sm text-gray-900 truncate group-hover:text-amber-900 transition-colors">{report.title}</p>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 ${
                        report.status === 'Approved' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 
                        report.status === 'Submitted' ? 'bg-blue-100 text-blue-800 border border-blue-200' : 
                        'bg-amber-100 text-amber-900 border border-amber-200'
                      }`}>
                        {report.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-gray-500 font-medium">
                      <span>Submitted: {report.date || 'Recently'}</span>
                      <span className="text-amber-800 font-bold">{user?.department} Component</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Batch Management & Department Archive Section - Matching Admin Design */}
        <div className="bg-gradient-to-r from-emerald-800 via-teal-800 to-emerald-900 rounded-2xl shadow-md p-4 sm:p-6 mt-4 sm:mt-6 text-white border border-emerald-700/50">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-white/20 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                <Archive className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
              </div>
              <div>
                <h3 className="text-base sm:text-xl font-black text-white leading-tight">
                  {user?.department || 'Department'} Batch Archives &amp; Management
                </h3>
                <p className="text-emerald-100 text-xs sm:text-sm font-medium mt-0.5">
                  Current Active Batch: <span className="font-bold text-amber-300">A.Y. {currentBatch}</span>
                </p>
                <p className="text-emerald-200/80 text-[11px] sm:text-xs mt-1 font-medium">
                  {students.length} students enrolled • {reports.length} reports filed • {archivedYears.length} historical batches
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 sm:flex-nowrap sm:items-center sm:space-x-3">
              <button
                type="button"
                onClick={handleOpenArchiveModal}
                className="bg-white/20 hover:bg-white/30 text-white px-4 py-2 sm:py-2.5 rounded-xl font-extrabold text-xs sm:text-sm transition-all flex items-center space-x-2 cursor-pointer shadow-sm hover:shadow-md active:scale-95"
              >
                <History className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300" />
                <span>View {user?.department} Archives</span>
              </button>
            </div>
          </div>
          <p className="text-emerald-200/90 text-xs mt-3.5 pt-3 border-t border-white/10 font-medium">
            * Historical student batches, letter templates, and department reports are preserved for auditing and accreditation.
          </p>
        </div>

        {/* Archive Modal - Historical Department Batches */}
        {showArchiveModal && (
          <div className="fixed inset-0 bg-emerald-950/75 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowArchiveModal(false)}>
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[85vh] flex flex-col border border-emerald-100 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="bg-gradient-to-r from-emerald-900 via-emerald-850 to-teal-900 text-white p-5 sm:p-6 flex items-center justify-between shadow-sm shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">{user?.department} Archived Batches</h3>
                    <p className="text-emerald-200 text-xs font-medium">Select a historical batch for your component</p>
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

              <div className="p-5 sm:p-6 overflow-y-auto space-y-3 max-h-[60vh]">
                <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                  <span className="text-xs font-bold text-gray-600">Archived Academic Batches</span>
                </div>

                {archivedYears.length === 0 ? (
                  <div className="text-center py-10">
                    <History className="w-12 h-12 text-emerald-200 mx-auto mb-2 opacity-50" />
                    <p className="text-gray-500 font-bold text-sm">No archived batches found for {user?.department}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {[...archivedYears].sort((a, b) => {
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
                    }).map((year, idx) => {
                      // Calculate strictly department students count for this batch
                      const sList = year.studentData || year.data?.studentData;
                      const deptStudentsCount = Array.isArray(sList) && sList.length > 0
                        ? sList.filter(s => s.department === user?.department).length
                        : (year.data?.[(user?.department || '').toLowerCase()] ?? Math.max(1, Math.round((year.students || 0) / 3)));

                      return (
                        <div
                          key={year.id || year.year || `batch-year-${idx}`}
                          className="flex flex-col sm:flex-row sm:items-center justify-between bg-gray-50/80 hover:bg-emerald-50/60 rounded-2xl p-4 sm:p-5 border border-gray-200/80 hover:border-emerald-300 transition-all gap-3 shadow-2xs group"
                        >
                          <div className="flex items-center space-x-3.5">
                            <div>
                              <h4 className="text-base font-black text-emerald-950">Batch {year.year}</h4>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-full">
                                  {deptStudentsCount} {user?.department} Students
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
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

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

        {/* Archive Detail View Modal for Instructor - Identical to Admin Design with strict department access */}
        {showArchiveDetails && archiveViewData && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowArchiveDetails(false)}>
            <div className="bg-white rounded-xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="sticky top-0 bg-emerald-900 text-white p-4 flex flex-wrap items-center justify-between gap-3 rounded-t-xl z-20 shadow-md">
                <h3 className="text-base sm:text-lg font-bold flex items-center">
                  <Archive className="w-5 h-5 mr-2 text-amber-300" />
                  {user?.department} Batch {archiveViewData.year} Archive Details
                </h3>
              </div>

              <div className="p-3 sm:p-6 space-y-3 sm:space-y-5">
                {/* Archive Summary - Component Specific */}
                {(() => {
                  const stList = (archiveViewData?.studentData || []).filter(s => s && s.department === user?.department);
                  const totalStudents = stList.length;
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
                  const passCount = evaluated.filter(s => s.ev.isPass).length;
                  const failCount = evaluated.filter(s => s.ev.isFail).length;
                  const incCount = evaluated.filter(s => s.ev.isInc).length;
                  const dropCount = evaluated.filter(s => s.ev.isDrp).length;

                  return (
                    <div className="space-y-4">
                      {/* Compact Component Summary Cards */}
                      <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-3 sm:p-5 shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2.5 sm:mb-4">
                          <div>
                            <h4 className="text-xs sm:text-base font-black text-amber-950 uppercase tracking-wider">
                              {user?.department} {is1stSemOnly ? 'Enrollees & Semestral Completion' : 'Enrollees & Graduates'} Summary
                            </h4>
                            <p className="text-[10px] sm:text-xs text-amber-800 font-medium">Official verified demographic distribution for your component</p>
                          </div>
                          <span className="text-[10.5px] sm:text-xs font-black px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-amber-200/90 text-amber-950 border border-amber-300 shadow-2xs">
                            {archiveViewData?.year || 'Academic Year'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-center">
                          <div className="bg-white rounded-xl p-2.5 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-lg sm:text-2xl font-black text-emerald-700">{totalStudents}</p>
                              <p className="text-[10.5px] sm:text-xs font-bold text-gray-700">{user?.department} Enrollees</p>
                            </div>
                            <p className="text-[9.5px] sm:text-[11px] text-slate-500 font-medium mt-0.5 sm:mt-1">Total Registered</p>
                          </div>
                          <div className="bg-white rounded-xl p-2.5 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-lg sm:text-2xl font-black text-emerald-600">{passCount}</p>
                              <p className="text-[10.5px] sm:text-xs font-bold text-gray-700">{is1stSemOnly ? 'Passed (1st Sem)' : 'Passed (Grad)'}</p>
                            </div>
                            <p className="text-[9.5px] sm:text-[11px] text-emerald-700 font-extrabold mt-0.5 sm:mt-1">
                              {totalStudents > 0 ? Math.round((passCount / totalStudents) * 100) : 0}% Pass Rate
                            </p>
                          </div>
                          <div className="bg-white rounded-xl p-2.5 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-lg sm:text-2xl font-black text-amber-600">{incCount}</p>
                              <p className="text-[10.5px] sm:text-xs font-bold text-gray-700">Incomplete (INC)</p>
                            </div>
                            <p className="text-[9.5px] sm:text-[11px] text-amber-700 font-extrabold mt-0.5 sm:mt-1">Make-Up Pending</p>
                          </div>
                          <div className="bg-white rounded-xl p-2.5 sm:p-4 border border-amber-100 shadow-2xs flex flex-col justify-between">
                            <div>
                              <p className="text-lg sm:text-2xl font-black text-rose-600">{failCount + dropCount}</p>
                              <p className="text-[10.5px] sm:text-xs font-bold text-gray-700">Failed / Dropped</p>
                            </div>
                            <p className="text-[9.5px] sm:text-[11px] text-rose-700 font-extrabold mt-0.5 sm:mt-1">
                              {failCount} Fail • {dropCount} Drop
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Student Information Section - Only Instructor's Students */}
                      <div>
                        <h4 className="text-sm sm:text-base font-semibold text-green-800 mb-2.5 border-b pb-2 flex items-center justify-between">
                          <span className="flex items-center">
                            <Users className="w-4 h-4 sm:w-5 sm:h-5 mr-1.5 sm:mr-2" />
                            {user?.department} Student Records &amp; Official Grades
                          </span>
                          <span className="text-[11px] sm:text-xs font-bold text-gray-500">
                            {evaluated.length} Students Listed
                          </span>
                        </h4>
                        <ArchiveStudentsTable evaluated={evaluated} emptyMessage={`No ${user?.department || ''} students recorded in this batch`} />
                      </div>
                    </div>
                  );
                })()}

                {/* Report Details Section */}
                <div>
                  <h4 className="text-md font-semibold text-green-800 mb-3 border-b pb-2 flex items-center">
                    <FileText className="w-5 h-5 mr-2" />
                    {user?.department} Reports &amp; Documentation
                  </h4>
                  {archiveViewData.reportData && archiveViewData.reportData.length > 0 ? (
                    <div className="space-y-3">
                      {archiveViewData.reportData.map((report, idx) => (
                        <div key={report.id || `arch-report-${idx}`} className="bg-gray-50 rounded-lg p-4">
                          <div className="flex items-center justify-between mb-2">
                            <h5 className="font-medium text-gray-800">{report.title}</h5>
                            <span className="px-2 py-1 rounded text-xs bg-emerald-100 text-emerald-800 font-bold">
                              {report.department}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 mb-2">{report.description}</p>
                          <div className="flex items-center gap-3 mt-1 text-xs text-gray-500">
                            {report.due_date && <span>Due: {new Date(report.due_date).toLocaleDateString()}</span>}
                            <span>{report.submission_count ?? report.submissions?.length ?? 0} submission(s)</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-gray-500 text-center py-4 text-xs">No {user?.department} reports recorded in this batch</p>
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

                      const deptEvents = events.filter(e => (e.dept || e.track) === 'All' || (e.dept || e.track) === 'All Tracks' || e.category === 'Holiday' || e.type === 'holiday' || (e.dept || e.track) === user?.department);
                      if (deptEvents.length === 0) {
                        return <p className="text-gray-500 text-xs col-span-2 text-center py-3 font-medium">No activity schedule recorded for this batch archive.</p>;
                      }

                      return deptEvents.map((evt, idx) => (
                        <div key={evt.id || `${evt.date}_${evt.title || ''}_${idx}`} className="bg-gray-50/80 border border-gray-200/80 rounded-xl p-3 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[11px] font-black text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md font-mono">{evt.date}</span>
                              <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                                evt.category === 'Holiday' || evt.type === 'holiday' ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-gray-200 text-gray-700'
                              }`}>{evt.category === 'Holiday' || evt.type === 'holiday' ? 'PH Holiday' : (evt.dept || 'All')}</span>
                            </div>
                            <h5 className="font-black text-gray-900 text-xs leading-tight mb-1">{evt.title}</h5>
                            <p className="text-[11px] text-gray-600 line-clamp-2">{evt.desc || evt.description}</p>
                          </div>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              </div>

              <div className="sticky bottom-0 bg-white p-4 border-t flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowArchiveDetails(false)}
                  className="px-6 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Camera QR Attendance Scanner Modal */}
        <AttendanceScannerModal
          isOpen={showAttendanceScanner}
          onClose={() => setShowAttendanceScanner(false)}
          currentDepartment={user?.department || 'CWTS'}
          currentUser={user}
          students={myStudents}
        />

        {/* 15-Day Attendance Matrix Modal */}
        {showAttendanceMatrix && (
          <StudentAttendanceMatrixModal
            isOpen={showAttendanceMatrix}
            onClose={() => setShowAttendanceMatrix(false)}
            students={myStudents}
            currentUser={user}
            currentDepartment={user?.department || 'CWTS'}
          />
        )}

        {/* Student Semester Grades Encoding & Grading Sheet Modal */}
        <StudentGradesModal
          isOpen={showGradesModal}
          onClose={() => setShowGradesModal(false)}
          students={myStudents}
          currentUser={user}
        />


      </main>
    </div>
  );
}

export default InstructorDashboard;

