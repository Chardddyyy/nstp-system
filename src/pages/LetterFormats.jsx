import { useState, useRef, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Sidebar from '../components/layout/Sidebar';
import { FileCheck, Plus, FileText, Download, Trash2, Edit3, CheckCircle, AlertCircle, X, Search, Menu, Paperclip, Eye, File, History, Archive, RotateCcw } from 'lucide-react';
import { downloadOfficialLetter, generateOfficialLetterHTML } from '../utils/letterDocumentGenerator';
import { letterTemplatesAPI } from '../services/api';
import xss from 'xss';

const DEFAULT_TEMPLATES = [];

export default function LetterFormats() {
  const { user, logout, viewingArchive, archiveViewData, setViewingArchive, setArchiveViewData, showToast } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [activeTab, setActiveTab] = useState(() => {
    if (user?.role === 'instructor' && user?.department) {
      return user.department;
    }
    return 'All';
  });
  const [searchTerm, setSearchTerm] = useState('');

  // Local storage persistence for custom uploaded letter formats
  const [templates, setTemplates] = useState(() => {
    try {
      const saved = localStorage.getItem('nstp_letter_templates');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Keep only user-created letter templates with uploaded file attachments
          const valid = parsed.filter(item => !String(item.id || '').startsWith('tpl-') && item.file && item.file.data);
          if (valid.length !== parsed.length) {
            localStorage.setItem('nstp_letter_templates', JSON.stringify(valid));
          }
          return valid;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [templateToDelete, setTemplateToDelete] = useState(null);

  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState(() => (user?.role === 'instructor' && user?.department ? user.department : 'All'));
  const [description, setDescription] = useState('');
  const [attachedFile, setAttachedFile] = useState(null); // { name, type, size, data }
  const [isDragging, setIsDragging] = useState(false);

  const [viewingFile, setViewingFile] = useState(null);
  const fileInputRef = useRef(null);

  // Load letter templates from MySQL backend API and keep synced across Admin & Instructors
  useEffect(() => {
    let isMounted = true;
    const syncLetterTemplates = async () => {
      try {
        const remote = await letterTemplatesAPI.getAll();
        if (Array.isArray(remote) && isMounted) {
          setTemplates(remote);
          try { localStorage.setItem('nstp_letter_templates', JSON.stringify(remote)); } catch (_) {}
        }
      } catch (err) {
        console.warn('Notice loading letter templates:', err.message);
      }
    };
    syncLetterTemplates();
    return () => { isMounted = false; };
  }, []);

  // Handle Escape key to close open overlays/modals in LetterFormats
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (viewingFile) {
          setViewingFile(null);
          return;
        }
        if (showAddModal) {
          setShowAddModal(false);
          setEditingTemplate(null);
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingFile, showAddModal, sidebarOpen]);

  const processFile = (file) => {
    if (!file) return;

    // Generous limit: up to 100MB for official scanned forms, PDF guidelines, and docs
    if (file.size > 100 * 1024 * 1024) {
      showToast('File size exceeds 100MB limit. Please upload a file under 100MB.', 'warning');
      return;
    }

    const formattedSize = file.size >= 1024 * 1024
      ? (file.size / (1024 * 1024)).toFixed(2) + ' MB'
      : (file.size / 1024).toFixed(1) + ' KB';

    const reader = new FileReader();
    reader.onload = () => {
      setAttachedFile({
        name: file.name,
        type: file.type,
        size: formattedSize,
        data: reader.result
      });
      showToast(`Selected document: ${file.name} (${formattedSize})`, 'success');
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      processFile(files[0]);
    }
  };

  const handleSaveTemplate = (e) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Please enter a template title.', 'warning');
      return;
    }

    // Require an actual uploaded file for custom templates
    const hasExistingFile = editingTemplate && editingTemplate.file && editingTemplate.file.data;
    if (!attachedFile && !hasExistingFile) {
      showToast('Please attach a document file (PDF, Word, or Image) before saving.', 'warning');
      return;
    }

    const finalFile = attachedFile || (editingTemplate ? editingTemplate.file : null);

    // Instructors can only create/edit letter formats for their own department
    const targetDept = user?.role === 'instructor' && user?.department
      ? user.department
      : (department || 'All');

    let updated;
    if (editingTemplate) {
      if (user?.role === 'instructor' && editingTemplate.department !== user.department) {
        showToast(`You can only edit letter formats for your assigned department (${user.department}).`, 'error');
        return;
      }
      const updatedTemplate = {
        ...editingTemplate,
        title: title.trim(),
        department: targetDept,
        description: (description || '').trim(),
        file: finalFile,
        updatedAt: new Date().toISOString()
      };
      letterTemplatesAPI.update(editingTemplate.id, updatedTemplate).catch(() => {});
      updated = templates.map(t => t.id === editingTemplate.id ? updatedTemplate : t);
      showToast('Template updated successfully!', 'success');
    } else {
      const newT = {
        id: Date.now().toString(),
        title: title.trim(),
        department: targetDept,
        description: (description || '').trim(),
        file: finalFile,
        createdBy: user?.name || (user?.role === 'instructor' ? `${user.department} Instructor` : 'Admin'),
        createdAt: new Date().toISOString()
      };
      letterTemplatesAPI.create(newT).catch(() => {});
      updated = [newT, ...templates];
      showToast(`New ${targetDept} letter format saved successfully!`, 'success');
    }

    const saveTemplatesToStorage = (list) => {
      try {
        const sanitized = (list || []).map(t => {
          if (t.file?.data && t.file.data.length > 200000) {
            return {
              ...t,
              file: {
                name: t.file.name,
                type: t.file.type,
                size: t.file.size
              }
            };
          }
          return t;
        });
        localStorage.setItem('nstp_letter_templates', JSON.stringify(sanitized));
      } catch (_) {}
    };

    setTemplates(updated);
    saveTemplatesToStorage(updated);

    if (user?.role === 'instructor' && user?.department) {
      setActiveTab(user.department);
    }

    setTitle('');
    setDescription('');
    setDepartment(user?.role === 'instructor' && user?.department ? user.department : 'All');
    setAttachedFile(null);
    setEditingTemplate(null);
    setShowAddModal(false);
  };

  const requestDeleteTemplate = (item) => {
    if (!item) return;
    if (user?.role === 'instructor' && item.department !== user.department) {
      showToast(`You can only delete letter formats for your own department (${user.department}).`, 'error');
      return;
    }
    setTemplateToDelete(item);
  };

  const confirmDeleteTemplate = () => {
    if (!templateToDelete) return;
    const target = templateToDelete;
    letterTemplatesAPI.delete(target.id).catch(() => {});
    const updated = templates.filter(t => t.id !== target.id);
    setTemplates(updated);
    try {
      const sanitized = updated.map(t => {
        if (t.file?.data && t.file.data.length > 200000) {
          return { ...t, file: { name: t.file.name, type: t.file.type, size: t.file.size } };
        }
        return t;
      });
      localStorage.setItem('nstp_letter_templates', JSON.stringify(sanitized));
    } catch (_) {}
    setTemplateToDelete(null);
    showToast('Letter format deleted successfully.', 'info');
  };



  const handleDownloadAttachment = (t) => {
    if (t.file?.data && t.file.data.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = t.file.data;
      a.download = t.file.name || `${t.title.replace(/\s+/g, '_')}_Attachment`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    if (t.rawTemplate || String(t.id || '').startsWith('tpl-')) {
      const batchYear = viewingArchive && archiveViewData?.year ? archiveViewData.year : '2024-2025';
      downloadOfficialLetter(t, batchYear);
      return;
    }
    showToast('No attached document file available for this letter format.', 'warning');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const availableTabs = useMemo(() => {
    if (user?.role === 'instructor' && user?.department) {
      return [user.department, 'All'];
    }
    return ['All', 'ROTC', 'CWTS', 'LTS'];
  }, [user]);

  const sourceTemplates = useMemo(() => (
    viewingArchive
      ? (Array.isArray(archiveViewData?.letterData) ? archiveViewData.letterData : (archiveViewData?.data?.letterData || []))
      : templates
  ), [viewingArchive, archiveViewData, templates]);

  const filteredTemplates = useMemo(() => {
    return sourceTemplates
      .filter(t => {
        if (user?.role === 'instructor' && user?.department) {
          const isAllowed = t.department === 'All' || t.department === user.department;
          if (!isAllowed) return false;
        }
        // Tab filtering:
        // When 'All' is selected for Admin: show ALL formats (All, CWTS, ROTC, LTS) so Admin sees everything!
        // When 'All' is selected for an Instructor: show general 'All' formats
        // When a specific department ('CWTS', 'ROTC', 'LTS') is selected: show templates for that department
        let deptMatch = false;
        if (activeTab === 'All') {
          deptMatch = user?.role === 'admin' ? true : t.department === 'All';
        } else {
          deptMatch = t.department === activeTab;
        }
        const searchMatch = t.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            (t.description || '').toLowerCase().includes(searchTerm.toLowerCase());
        return deptMatch && searchMatch;
      })
      .sort((a, b) => {
        // Priority 1: New / Custom formats uploaded by Admin (not starting with 'tpl-')
        const isCustomA = !String(a.id || '').startsWith('tpl-');
        const isCustomB = !String(b.id || '').startsWith('tpl-');
        if (isCustomA !== isCustomB) {
          return isCustomA ? -1 : 1;
        }
        // Priority 2: Highest date/timestamp first
        const timeA = new Date(a.updatedAt || a.createdAt || a.created_at || 0).getTime() || 0;
        const timeB = new Date(b.updatedAt || b.createdAt || b.created_at || 0).getTime() || 0;
        return timeB - timeA;
      });
  }, [sourceTemplates, user, activeTab, searchTerm]);

  return (
    <div className="min-h-screen bg-gray-50/50 text-gray-900 font-sans max-w-full overflow-x-hidden">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        user={user}
      />

      <main className={`min-h-screen flex-1 flex flex-col transition-all duration-300 p-3 sm:p-6 lg:p-8 ${sidebarOpen ? 'lg:ml-64' : ''}`}>
        {/* Hero Banner - Unified CvSU Naic Header */}
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white rounded-2xl sm:rounded-3xl p-3 sm:p-5 shadow-xl border border-emerald-800/40 relative mb-3 sm:mb-6 w-full">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 sm:gap-3 relative z-10 w-full">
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
                <h1 className="text-xs sm:text-lg lg:text-xl font-black tracking-tight text-white truncate leading-tight">
                  {viewingArchive ? `Archived Letter Formats - Batch ${archiveViewData?.year}` : 'Letter Formats & Attachments'}
                </h1>
              </div>
            </div>

            {(user?.role === 'admin' || user?.role === 'instructor') && !viewingArchive && (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setTitle('');
                    setDescription('');
                    setDepartment(user?.role === 'instructor' && user?.department ? user.department : 'All');
                    setAttachedFile(null);
                    setEditingTemplate(null);
                    setShowAddModal(true);
                  }}
                  className="flex items-center justify-center gap-1.5 sm:gap-2 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-emerald-950 font-black px-4 py-2.5 rounded-xl sm:rounded-2xl transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 w-full sm:w-auto cursor-pointer text-xs sm:text-sm shrink-0"
                >
                  <Plus className="w-4 h-4 text-emerald-950 stroke-[2.5]" />
                  <span className="whitespace-nowrap">Create Letter Format</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Viewing Archive Banner */}
        {viewingArchive && archiveViewData && (
          <div className="bg-amber-500/10 border border-amber-400/30 rounded-3xl p-4 sm:p-5 mb-6 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center space-x-3">
              <Archive className="w-6 h-6 text-amber-600 shrink-0" />
              <div>
                <h2 className="text-base font-black text-amber-900">
                  Archived Letter Formats — Batch {archiveViewData.year}
                </h2>
                <p className="text-xs text-amber-700 font-medium">Viewing archived batch templates. Editing is disabled.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setViewingArchive(false);
                setArchiveViewData(null);
              }}
              className="bg-amber-500 hover:bg-amber-600 text-emerald-950 px-4 py-2 rounded-2xl text-xs font-black transition-all shadow-md flex items-center space-x-2 shrink-0 active:scale-95 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Back to Current</span>
            </button>
          </div>
        )}

        {/* Filter Tabs & Search Bar — Perfectly Aligned */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 mb-6 w-full">
          {/* Search Box */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-emerald-700/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              id="letter-format-search"
              name="letterSearch"
              placeholder={user?.role === 'instructor' && user?.department ? `Search ${user.department} & general letter formats...` : "Search letter formats by title or description..."}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 h-11 sm:h-12 bg-white border border-gray-200/90 rounded-xl sm:rounded-2xl text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 shadow-2xs transition-all"
            />
          </div>

          {/* Department Filter Tabs — Same Height as Search Box */}
          <div className="flex items-center gap-1 p-1 bg-white border border-gray-200/90 rounded-xl sm:rounded-2xl shadow-2xs shrink-0 h-11 sm:h-12 overflow-x-auto">
            {availableTabs.map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-3.5 sm:px-5 h-full flex items-center justify-center rounded-lg sm:rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer whitespace-nowrap active:scale-95 ${
                  activeTab === tab
                    ? 'bg-emerald-800 text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Empty State vs Card Grid */}
        {filteredTemplates.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-gray-200/80 shadow-sm max-w-xl mx-auto my-6">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-4 border border-emerald-100 shadow-inner">
              <FileText className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-emerald-950">No Letter Formats Found</h3>
            <p className="text-gray-500 text-xs sm:text-sm mt-1 mb-6 leading-relaxed">
              {viewingArchive
                ? `No letter formats were recorded for Batch ${archiveViewData?.year || ''}.`
                : (searchTerm || activeTab !== 'All'
                  ? `No letter formats match your filter "${activeTab}" or search query.`
                  : 'The letter format list is empty. Click the button below to upload or create a letter format.')}
            </p>
            {!viewingArchive && (
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setTitle('');
                    setDescription('');
                    setDepartment(user?.role === 'instructor' && user?.department ? user.department : 'All');
                    setAttachedFile(null);
                    setEditingTemplate(null);
                    setShowAddModal(true);
                  }}
                  className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-5 py-2.5 rounded-xl text-xs sm:text-sm transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-amber-400" />
                  <span>Add Letter Format</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map((item) => (
              <div key={item.id} className="bg-white rounded-2xl p-5 border border-gray-200/90 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-xs font-black uppercase tracking-wider px-3 py-1 rounded-full border ${
                        item.department === 'ROTC' ? 'bg-red-50 text-red-700 border-red-200' :
                        item.department === 'CWTS' ? 'bg-green-50 text-green-700 border-green-200' :
                        item.department === 'LTS' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                        'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}>
                        {item.department === 'All' ? 'All Departments' : item.department}
                      </span>
                      {(() => {
                        const itemTime = new Date(item.createdAt || 0).getTime();
                        const isRecent = itemTime > 0 && (Date.now() - itemTime < 3 * 24 * 60 * 60 * 1000);
                        return isRecent ? (
                          <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 border border-amber-300 shadow-2xs">
                            NEW
                          </span>
                        ) : null;
                      })()}
                    </div>
                    <span className="text-xs text-gray-400 font-medium">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-black text-emerald-950 mb-2 leading-tight">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-gray-700 font-medium bg-gray-50/90 p-3.5 rounded-xl border border-gray-100 whitespace-pre-wrap leading-relaxed mb-3">
                    {item.description}
                  </p>

                  {/* Attachment Box */}
                  {item.file && (
                    <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <File className="w-5 h-5 text-emerald-700 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-emerald-950 truncate">{item.file.name}</p>
                          <p className="text-xs text-emerald-700 font-medium">{item.file.size}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 mt-2 sm:mt-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(item)}
                          className="px-3.5 py-1.5 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl transition-all shadow-xs cursor-pointer flex items-center gap-1.5 active:scale-95"
                          title="Download File"
                        >
                          <Download className="w-3.5 h-3.5 text-amber-300" />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-gray-100">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-gray-400 font-medium">
                      By {item.createdBy}
                    </span>
                    {item.createdByRole === 'admin' || item.createdBy === 'Admin' || item.createdBy === 'NSTP Administrator' ? (
                      <span className="text-[9.5px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300" title="Persistent across all batches">
                        Official Template
                      </span>
                    ) : (
                      <span className="text-[9.5px] font-black uppercase px-2 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-300" title="Batch-specific format uploaded by instructor">
                        Batch Format
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Instructors can ONLY edit/delete letters belonging to their own department; Admins can manage any (Disabled in Archive Mode) */}
                    {!viewingArchive && (user?.role === 'admin' || (user?.role === 'instructor' && item.department === user?.department)) && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplate(item);
                            setTitle(item.title);
                            setDepartment(item.department);
                            setDescription(item.description);
                            setAttachedFile(item.file || null);
                            setShowAddModal(true);
                          }}
                          className="p-2 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-xl transition-colors cursor-pointer"
                          title="Edit"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => requestDeleteTemplate(item)}
                          className="p-2 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                          title="Delete Format"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add / Edit Modal */}
        {showAddModal && (
          <div className="fixed inset-0 bg-emerald-950/70 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setShowAddModal(false)}>
            <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full max-h-[90vh] overflow-hidden flex flex-col border border-emerald-100" onClick={e => e.stopPropagation()}>
              <div className="bg-gradient-to-r from-emerald-900 to-teal-900 text-white p-5 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-2.5">
                  <FileCheck className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-black tracking-tight">
                    {editingTemplate ? 'Edit Letter Format' : 'Create Letter Format'}
                  </h3>
                </div>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-emerald-200 hover:text-white p-1 rounded-lg transition-colors cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveTemplate} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 text-xs sm:text-sm">
                <div>
                  <div className="mb-1.5">
                    <label htmlFor="letter-format-title" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">Letter Title *</label>
                  </div>
                  <input
                    type="text"
                    id="letter-format-title"
                    name="letterTitle"
                    required
                    placeholder="e.g. ROTC Absence & Medical Clearance Form"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                  />
                </div>

                {/* Only Admin sees the Category dropdown; for Instructors it's locked to their department */}
                {user?.role === 'admin' ? (
                  <div>
                    <label htmlFor="letter-format-department" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Department Category *</label>
                    <select
                      id="letter-format-department"
                      name="letterDepartment"
                      value={department}
                      onChange={e => setDepartment(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                    >
                      <option value="All">All Departments</option>
                      <option value="ROTC">ROTC</option>
                      <option value="CWTS">CWTS</option>
                      <option value="LTS">LTS</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Department Category *</label>
                    <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-xl space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-1 text-white rounded-lg text-xs font-black uppercase shadow-xs ${
                          user?.department === 'ROTC' ? 'bg-red-600' :
                          user?.department === 'CWTS' ? 'bg-emerald-700' :
                          user?.department === 'LTS' ? 'bg-purple-700' : 'bg-emerald-800'
                        }`}>
                          {user?.department}
                        </span>
                        <span className="text-emerald-950 text-xs font-bold">Locked to {user?.department} Only</span>
                      </div>
                      <p className="text-[11px] text-gray-600 font-medium leading-relaxed">
                        Letter formats are strictly published to <strong>{user?.department}</strong>. Instructors are restricted from publishing formats to All Departments, {['ROTC', 'CWTS', 'LTS'].filter(d => d !== user?.department).join(' or ')}.
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="letter-format-description" className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">Description &amp; Guidelines (Optional)</label>
                  <textarea
                    rows={3}
                    id="letter-format-description"
                    name="letterDescription"
                    placeholder="Enter optional description, instructions, or template body guidelines..."
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 leading-relaxed font-medium"
                  />
                </div>

                {/* File Attachment Upload — Mandatory */}
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-gray-700 mb-1.5">
                    Attach Official Document / Form <span className="text-rose-600">* (Required)</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    id="letter-format-file-input"
                    name="letterFileInput"
                    onChange={handleFileChange}
                    accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                    className="hidden"
                  />
                  
                  {attachedFile ? (
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      className={`border rounded-xl p-3 flex items-center justify-between transition-all ${
                        isDragging
                          ? 'bg-emerald-100 border-2 border-dashed border-emerald-600 ring-2 ring-emerald-500/40 scale-[1.01]'
                          : 'bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-emerald-200/70 flex items-center justify-center shrink-0">
                          <Paperclip className="w-4 h-4 text-emerald-800" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-emerald-950 truncate">{attachedFile.name}</p>
                          <p className="text-[10px] text-emerald-700 font-medium">
                            {attachedFile.size} {isDragging ? '• Drop new file to replace' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 text-emerald-800 hover:bg-emerald-200/80 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          onClick={() => setAttachedFile(null)}
                          className="px-2.5 py-1 text-rose-600 hover:text-rose-800 hover:bg-rose-100/70 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      className={`w-full py-4 px-4 border-2 border-dashed rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-2 cursor-pointer shadow-2xs select-none ${
                        isDragging
                          ? 'border-emerald-600 bg-emerald-100 ring-4 ring-emerald-500/30 scale-[1.01]'
                          : 'border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50 text-emerald-900'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-emerald-800">
                        <Paperclip className={`w-4 h-4 text-emerald-700 transition-transform ${isDragging ? 'scale-125 animate-bounce' : ''}`} />
                        <span className="text-xs font-bold">
                          {isDragging ? 'Drop file here to upload' : 'Drag & drop or click to select document'}
                        </span>
                      </div>
                      <span className="text-[11px] text-emerald-700/80 font-medium">
                        (PDF, Word, or Image up to 100MB) *
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    {editingTemplate ? 'Save Changes' : 'Save Letter Format'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* View Attachment Preview Modal */}
        {viewingFile && (
          <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setViewingFile(null)}>
            <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="bg-emerald-900 text-white p-4 flex items-center justify-between shrink-0">
                <p className="text-xs font-bold truncate">{viewingFile.name}</p>
                <button type="button" onClick={() => setViewingFile(null)} className="text-white/80 hover:text-white p-1 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 sm:p-6 flex-1 overflow-auto flex flex-col items-center justify-center bg-gray-100">
                {viewingFile.type?.startsWith('image/') && viewingFile.data ? (
                  <img src={viewingFile.data} alt={viewingFile.name} className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-md" />
                ) : viewingFile.rawTemplate ? (
                  <div className="w-full max-w-2xl bg-white rounded-2xl p-6 shadow-md border border-gray-200 text-left overflow-y-auto max-h-[60vh]">
                    <div dangerouslySetInnerHTML={{ __html: xss(generateOfficialLetterHTML(viewingFile.rawTemplate, viewingFile.batchYear || '2024-2025')) }} />
                    <div className="mt-6 pt-4 border-t flex justify-end">
                      <button
                        type="button"
                        onClick={() => downloadOfficialLetter(viewingFile.rawTemplate, viewingFile.batchYear || '2024-2025')}
                        className="inline-flex items-center gap-2 bg-emerald-800 hover:bg-emerald-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-md transition-all cursor-pointer"
                      >
                        <Download className="w-4 h-4" /> Download Official Document (.doc)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center p-8 bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-md">
                    <File className="w-16 h-16 text-emerald-700 mx-auto mb-3" />
                    <p className="font-bold text-sm text-gray-900 mb-1">{viewingFile.name}</p>
                    <p className="text-xs text-gray-500 mb-4">{viewingFile.size}</p>
                    <button
                      type="button"
                      onClick={() => {
                        if (viewingFile.data && viewingFile.data.startsWith('data:')) {
                          const a = document.createElement('a');
                          a.href = viewingFile.data;
                          a.download = viewingFile.name;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                        } else if (viewingFile.rawTemplate) {
                          downloadOfficialLetter(viewingFile.rawTemplate, viewingFile.batchYear || '2024-2025');
                        }
                      }}
                      className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-md transition-all cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> Download File
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {/* Delete Format Confirmation Modal in Strict English */}
        {templateToDelete && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in"
            onClick={() => setTemplateToDelete(null)}
          >
            <div 
              className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-rose-200 animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <div className="flex items-center space-x-3 text-rose-600 mb-4">
                  <div className="w-12 h-12 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
                    <Trash2 className="w-6 h-6 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-gray-900">Delete Letter Format</h3>
                    <p className="text-xs text-gray-500 font-medium">This action will remove this official letter template.</p>
                  </div>
                </div>

                <p className="text-sm text-gray-700 mb-6 leading-relaxed">
                  Are you sure you want to delete <strong className="text-gray-900">"{templateToDelete.title}"</strong> ({templateToDelete.department})? This action cannot be undone.
                </p>

                <div className="flex items-center justify-end space-x-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setTemplateToDelete(null)}
                    className="px-4 py-2 border border-gray-200 text-gray-700 hover:bg-gray-100 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmDeleteTemplate}
                    className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs sm:text-sm font-black transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    Delete Format
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
