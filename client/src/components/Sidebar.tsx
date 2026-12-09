import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  Flame,
  Folder as FolderIcon,
  Layers,
  List as ListIcon,
  Lock,
  Pencil,
  Plus,
  Share2,
  Sun,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  BootstrapPayload,
  EntityType,
  FilterState,
  NavSelection,
} from '../types';
import { isOverdue } from '../utils/constants';
import { getAvailableStatuses } from '../utils/grouping';
import { canFullEdit, roleBadgeClass, roleLabel } from '../utils/permissions';
import { safeStorage } from '../utils/storage';
import { Avatar } from './Avatar';

const SIDEBAR_SECTIONS_KEY = 'gridflow_sidebar_sections_v1';

interface SidebarSectionsState {
  smartViews: boolean;
  spaces: boolean;
  statuses: boolean;
  groups: boolean;
  team: boolean;
}

const DEFAULT_SECTIONS: SidebarSectionsState = {
  smartViews: true,
  spaces: true,
  statuses: false,
  groups: false,
  team: false,
};

function loadSidebarSections(): SidebarSectionsState {
  try {
    const raw = safeStorage.getItem(SIDEBAR_SECTIONS_KEY);
    if (raw) return { ...DEFAULT_SECTIONS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_SECTIONS;
}

interface SidebarProps {
  data: BootstrapPayload;
  selection: NavSelection;
  filters: FilterState;
  onChangeFilters: (f: FilterState) => void;
  onSelect: (sel: NavSelection) => void;
  onSwitchUser: (userId: string) => void;
  onOpenMembers: () => void;
  onOpenTeams: () => void;
  onOpenCreateSpace: () => void;
  onOpenCreateFolder: (spaceId: string) => void;
  onOpenCreateList: (spaceId: string, folderId: string | null) => void;
  onOpenShare: (entityType: EntityType, entityId: string, name: string) => void;
  onDeleteSpace: (spaceId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onDeleteList: (listId: string) => void;
  onRenameSpace: (spaceId: string, name: string) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onRenameList: (listId: string, name: string) => void;
  onDuplicateSpace: (spaceId: string) => void;
  onDuplicateFolder: (folderId: string) => void;
  onDuplicateList: (listId: string) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  data,
  selection,
  filters,
  onChangeFilters,
  onSelect,
  onSwitchUser,
  onOpenMembers,
  onOpenTeams,
  onOpenCreateSpace,
  onOpenCreateFolder,
  onOpenCreateList,
  onOpenShare,
  onDeleteSpace,
  onDeleteFolder,
  onDeleteList,
  onRenameSpace,
  onRenameFolder,
  onRenameList,
  onDuplicateSpace,
  onDuplicateFolder,
  onDuplicateList,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const [expandedSpaces, setExpandedSpaces] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    data.spaces.forEach((s) => {
      init[s.id] = true;
    });
    return init;
  });
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    data.folders.forEach((f) => {
      init[f.id] = true;
    });
    return init;
  });
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState<SidebarSectionsState>(loadSidebarSections);

  const toggleSection = (key: keyof SidebarSectionsState) => {
    setSectionsOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      safeStorage.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(next));
      return next;
    });
  };
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLabel = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  const todayIso = now.toISOString().slice(0, 10);
  const assignedToMeCount = data.tasks.filter((t) =>
    t.assigneeIds.includes(data.currentUser.id)
  ).length;
  const dueTodayCount = data.tasks.filter(
    (t) => t.dueDate && t.dueDate.slice(0, 10) === todayIso
  ).length;
  const overdueCount = data.tasks.filter((t) =>
    isOverdue(t.dueDate, t.status)
  ).length;
  const urgentHighCount = data.tasks.filter(
    (t) => t.priority === 'urgent' || t.priority === 'high'
  ).length;

  const activeSpaceId =
    selection.type === 'space' ||
    selection.type === 'folder' ||
    selection.type === 'list'
      ? selection.spaceId
      : undefined;
  const availableStatuses = getAvailableStatuses(data, activeSpaceId);

  const { currentUser, users, workspace, spaces, folders, lists, effectivePermissions } = data;
  const canCreateSpace =
    currentUser.workspaceRole === 'owner' ||
    currentUser.workspaceRole === 'admin' ||
    currentUser.workspaceRole === 'member';

  const toggleSpace = (spaceId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedSpaces((prev) => ({ ...prev, [spaceId]: !(prev[spaceId] ?? true) }));
  };

  const toggleFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !(prev[folderId] ?? true) }));
  };

  const sortedSpaces = [...spaces].sort((a, b) => a.order - b.order);

  return (
    <>
      {mobileOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      {/* Workspace Header */}
      <div className="sidebar-workspace">
        <div className="workspace-brand">
          <div
            className="workspace-logo"
            style={{ backgroundColor: workspace.color || '#7B68EE' }}
          >
            {workspace.name.charAt(0).toUpperCase()}
          </div>
          <div className="workspace-info">
            <div className="workspace-name">{workspace.name}</div>
            <div className="workspace-sub">{users.length} members</div>
          </div>
        </div>
        <button
          className="icon-btn"
          title="Invite & Manage Members"
          onClick={onOpenMembers}
        >
          <Users size={16} />
        </button>
      </div>

      {/* Current User & Role Switcher */}
      {(() => {
        const isDomainViewer = currentUser.id.startsWith('domain-viewer-');
        const canPreviewSwitch =
          !isDomainViewer &&
          (!data.authenticatedEmail ||
            currentUser.workspaceRole === 'owner' ||
            currentUser.workspaceRole === 'admin');
        return (
          <div className="user-switcher-wrap">
            <button
              className="user-switcher-btn"
              onClick={() => {
                if (canPreviewSwitch) setUserMenuOpen((o) => !o);
              }}
              title={
                isDomainViewer
                  ? 'Domain View-Only access (ask an Admin to invite you for edit access)'
                  : canPreviewSwitch
                  ? 'Switch active user to test workspace permissions'
                  : 'Signed in via Google SSO'
              }
              style={!canPreviewSwitch ? { cursor: 'default' } : undefined}
            >
              <Avatar user={currentUser} size="sm" />
              <div className="user-switcher-meta">
                <span className="user-switcher-name">{currentUser.name}</span>
                <span className={`role-pill ${roleBadgeClass(currentUser.workspaceRole)}`}>
                  {isDomainViewer ? 'Domain Viewer' : roleLabel(currentUser.workspaceRole)}
                </span>
              </div>
              {canPreviewSwitch && <ChevronDown size={14} className="muted-icon" />}
            </button>
            {data.authenticatedEmail && (
              <div
                className="sso-badge"
                title={`Signed in via Google SSO as ${data.authenticatedEmail}`}
              >
                Google SSO: {data.authenticatedEmail}
              </div>
            )}

            {userMenuOpen && canPreviewSwitch && (
              <div className="user-switcher-dropdown">
                <div className="dropdown-header">Switch User (Test Permissions)</div>
                {users.map((u) => (
                  <button
                    key={u.id}
                    className={`dropdown-user-item ${u.id === currentUser.id ? 'active' : ''}`}
                    onClick={() => {
                      onSwitchUser(u.id);
                      setUserMenuOpen(false);
                    }}
                  >
                    <Avatar user={u} size="xs" />
                    <div className="dropdown-user-text">
                      <span className="dropdown-user-name">{u.name}</span>
                      <span className="dropdown-user-email">{u.email}</span>
                    </div>
                    <span className={`role-pill ${roleBadgeClass(u.workspaceRole)}`}>
                      {roleLabel(u.workspaceRole)}
                    </span>
                  </button>
                ))}
                <div className="dropdown-divider" />
                <button
                  className="dropdown-action-btn"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onOpenMembers();
                  }}
                >
                  <Users size={13} />
                  <span>Manage Members & Roles</span>
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Live Date & Clock Card */}
      <div className="sidebar-clock-card">
        <span>{dateLabel}</span>
        <strong>{timeLabel}</strong>
      </div>

      {/* SMART VIEWS */}
      <div className="sidebar-spaces-header">
        <button
          type="button"
          className="sidebar-section-toggle"
          onClick={() => toggleSection('smartViews')}
        >
          {sectionsOpen.smartViews ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>SMART VIEWS</span>
        </button>
      </div>
      {sectionsOpen.smartViews && <div className="sidebar-section">
        <button
          className={`nav-item ${
            selection.type === 'everything' &&
            (!filters.quickFilter || filters.quickFilter === 'none') &&
            (!filters.statusFilter || filters.statusFilter === 'all') &&
            filters.assigneeId === 'all'
              ? 'active'
              : ''
          }`}
          onClick={() => {
            onSelect({ type: 'everything' });
            onChangeFilters({
              ...filters,
              quickFilter: 'none',
              statusFilter: 'all',
              assigneeId: 'all',
            });
          }}
        >
          <Layers size={15} />
          <span>All Tasks</span>
          <span className="nav-count">{data.tasks.length}</span>
        </button>
        <button
          className={`nav-item ${
            selection.type === 'assigned' || filters.quickFilter === 'my_tasks'
              ? 'active'
              : ''
          }`}
          onClick={() => {
            onSelect({ type: 'everything' });
            onChangeFilters({
              ...filters,
              quickFilter: 'my_tasks',
              statusFilter: 'all',
            });
          }}
        >
          <UserCheck size={15} />
          <span>Assigned to Me</span>
          <span className="nav-count">{assignedToMeCount}</span>
        </button>
        <button
          className={`nav-item ${filters.quickFilter === 'due_today' ? 'active' : ''}`}
          onClick={() => {
            onSelect({ type: 'everything' });
            onChangeFilters({
              ...filters,
              quickFilter: filters.quickFilter === 'due_today' ? 'none' : 'due_today',
            });
          }}
        >
          <Sun size={15} className="smart-icon-amber" />
          <span>Due Today</span>
          <span className="nav-count">{dueTodayCount}</span>
        </button>
        <button
          className={`nav-item ${filters.quickFilter === 'overdue' ? 'active' : ''}`}
          onClick={() => {
            onSelect({ type: 'everything' });
            onChangeFilters({
              ...filters,
              quickFilter: filters.quickFilter === 'overdue' ? 'none' : 'overdue',
            });
          }}
        >
          <AlertCircle size={15} className="smart-icon-red" />
          <span>Overdue</span>
          <span className={`nav-count ${overdueCount > 0 ? 'nav-count-danger' : ''}`}>
            {overdueCount}
          </span>
        </button>
        <button
          className={`nav-item ${filters.quickFilter === 'high_urgent' ? 'active' : ''}`}
          onClick={() => {
            onSelect({ type: 'everything' });
            onChangeFilters({
              ...filters,
              quickFilter: filters.quickFilter === 'high_urgent' ? 'none' : 'high_urgent',
            });
          }}
        >
          <Flame size={15} className="smart-icon-orange" />
          <span>Urgent & High</span>
          <span className="nav-count">{urgentHighCount}</span>
        </button>
      </div>}

      {/* STATUSES */}
      <div className="sidebar-spaces-header">
        <button
          type="button"
          className="sidebar-section-toggle"
          onClick={() => toggleSection('statuses')}
        >
          {sectionsOpen.statuses ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>STATUSES</span>
        </button>
        {filters.statusFilter && filters.statusFilter !== 'all' && (
          <button
            type="button"
            className="btn-link-xs"
            onClick={() => onChangeFilters({ ...filters, statusFilter: 'all' })}
          >
            Reset
          </button>
        )}
      </div>
      {sectionsOpen.statuses && (
      <div className="sidebar-section">
        {availableStatuses.map((st) => {
          const stCount = data.tasks.filter(
            (t) => t.status.toUpperCase() === st.name.toUpperCase()
          ).length;
          const isActive =
            (filters.statusFilter || 'all').toUpperCase() === st.name.toUpperCase();
          return (
            <button
              key={st.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  statusFilter: isActive ? 'all' : st.name,
                })
              }
            >
              <span
                className="status-dot"
                style={{ backgroundColor: st.color }}
              />
              <span>{st.name}</span>
              <span className="nav-count">{stCount}</span>
            </button>
          );
        })}
      </div>
      )}

      {/* USER GROUPS / TEAMS */}
      <div className="sidebar-spaces-header">
        <button
          type="button"
          className="sidebar-section-toggle"
          onClick={() => toggleSection('groups')}
        >
          {sectionsOpen.groups ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>USER GROUPS</span>
        </button>
        <button
          type="button"
          className="sidebar-add-pill"
          onClick={onOpenTeams}
          title="Create or manage user groups / teams"
        >
          + Group
        </button>
      </div>
      {sectionsOpen.groups && (
      <div className="sidebar-section">
        {(data.teams || []).length === 0 ? (
          <div className="muted-text" style={{ padding: '4px 10px', fontSize: 11.5 }}>
            No groups yet
          </div>
        ) : (
          (data.teams || []).map((t) => {
            const isActive = filters.teamFilter === t.id;
            const memSet = new Set(t.memberIds);
            const tCount = data.tasks.filter((task) =>
              task.assigneeIds.some((id) => memSet.has(id))
            ).length;
            return (
              <button
                key={t.id}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() =>
                  onChangeFilters({
                    ...filters,
                    teamFilter: isActive ? 'all' : t.id,
                  })
                }
              >
                <span
                  className="status-dot"
                  style={{ backgroundColor: t.color || '#7B68EE' }}
                />
                <span>{t.name}</span>
                <span className="nav-count">{tCount}</span>
              </button>
            );
          })
        )}
      </div>
      )}

      {/* TEAM */}
      <div className="sidebar-spaces-header">
        <button
          type="button"
          className="sidebar-section-toggle"
          onClick={() => toggleSection('team')}
        >
          {sectionsOpen.team ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>TEAM</span>
        </button>
        <button
          type="button"
          className="sidebar-add-pill"
          onClick={onOpenMembers}
          title="Invite or manage team members"
        >
          + Add
        </button>
      </div>
      {sectionsOpen.team && (
      <div className="sidebar-section">
        {users.map((u) => {
          const isActive = filters.assigneeId === u.id;
          const uCount = data.tasks.filter((t) => t.assigneeIds.includes(u.id)).length;
          return (
            <button
              key={u.id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  assigneeId: isActive ? 'all' : u.id,
                })
              }
            >
              <Avatar user={u} size="xs" />
              <span>{u.name}</span>
              <span className="nav-count">{uCount}</span>
            </button>
          );
        })}
      </div>
      )}

      {/* Spaces Hierarchy */}
      <div className="sidebar-spaces-header">
        <button
          type="button"
          className="sidebar-section-toggle"
          onClick={() => toggleSection('spaces')}
        >
          {sectionsOpen.spaces ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>SPACES</span>
        </button>
        {canCreateSpace && (
          <button
            className="icon-btn-sm"
            title="New Space"
            onClick={onOpenCreateSpace}
          >
            <Plus size={14} />
          </button>
        )}
      </div>

      {sectionsOpen.spaces && <div className="sidebar-tree">
        {sortedSpaces.length === 0 && (
          <div className="sidebar-empty">No accessible spaces</div>
        )}

        {sortedSpaces.map((space) => {
          const isExpanded = expandedSpaces[space.id] ?? true;
          const spaceAccess = effectivePermissions.spaces[space.id];
          const spaceCanShare = canFullEdit(spaceAccess);
          const spaceCanCreateChild =
            spaceAccess === 'edit' || spaceAccess === 'full_edit';

          const spaceFolders = folders
            .filter((f) => f.spaceId === space.id)
            .sort((a, b) => a.order - b.order);
          const folderlessLists = lists
            .filter((l) => l.spaceId === space.id && !l.folderId)
            .sort((a, b) => a.order - b.order);

          const isSpaceSelected =
            selection.type === 'space' && selection.spaceId === space.id;

          return (
            <div key={space.id} className="tree-space">
              <div
                className={`tree-row tree-space-row ${isSpaceSelected ? 'active' : ''}`}
                onClick={() => onSelect({ type: 'space', spaceId: space.id })}
              >
                <button
                  className="tree-chevron"
                  onClick={(e) => toggleSpace(space.id, e)}
                  aria-label="Toggle space"
                >
                  {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                <span
                  className="space-badge"
                  style={{ backgroundColor: space.color || '#7B68EE' }}
                >
                  {space.name.charAt(0).toUpperCase()}
                </span>
                <span className="tree-label">{space.name}</span>
                {space.isPrivate && (
                  <Lock size={12} className="lock-icon" aria-label="Private Space" />
                )}
                <div className="tree-actions" onClick={(e) => e.stopPropagation()}>
                  {spaceCanShare && (
                    <>
                      <button
                        className="icon-btn-xs"
                        title="Rename Space"
                        onClick={() => {
                          const next = window.prompt('Rename Space', space.name);
                          if (next && next.trim() && next.trim() !== space.name) {
                            onRenameSpace(space.id, next.trim());
                          }
                        }}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        className="icon-btn-xs"
                        title="Duplicate Space"
                        onClick={() => onDuplicateSpace(space.id)}
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        className="icon-btn-xs"
                        title="Share Space"
                        onClick={() => onOpenShare('space', space.id, space.name)}
                      >
                        <Share2 size={11} />
                      </button>
                      <button
                        className="icon-btn-xs danger"
                        title="Delete Space"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Delete Space "${space.name}" and all folders, lists, and tasks inside it?`
                            )
                          ) {
                            onDeleteSpace(space.id);
                          }
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </>
                  )}
                  {spaceCanCreateChild && (
                    <>
                      <button
                        className="icon-btn-xs"
                        title="New Folder"
                        onClick={() => onOpenCreateFolder(space.id)}
                      >
                        <FolderIcon size={12} />
                      </button>
                      <button
                        className="icon-btn-xs"
                        title="New List"
                        onClick={() => onOpenCreateList(space.id, null)}
                      >
                        <Plus size={12} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="tree-children">
                  {/* Folders */}
                  {spaceFolders.map((folder) => {
                    const fExpanded = expandedFolders[folder.id] ?? true;
                    const folderAccess = effectivePermissions.folders[folder.id];
                    const folderCanShare = canFullEdit(folderAccess);
                    const folderCanCreateList =
                      folderAccess === 'edit' || folderAccess === 'full_edit';
                    const folderLists = lists
                      .filter((l) => l.folderId === folder.id)
                      .sort((a, b) => a.order - b.order);

                    const isFolderSelected =
                      selection.type === 'folder' && selection.folderId === folder.id;

                    return (
                      <div key={folder.id} className="tree-folder">
                        <div
                          className={`tree-row tree-folder-row ${isFolderSelected ? 'active' : ''}`}
                          onClick={() =>
                            onSelect({
                              type: 'folder',
                              spaceId: space.id,
                              folderId: folder.id,
                            })
                          }
                        >
                          <button
                            className="tree-chevron"
                            onClick={(e) => toggleFolder(folder.id, e)}
                            aria-label="Toggle folder"
                          >
                            {fExpanded ? (
                              <ChevronDown size={12} />
                            ) : (
                              <ChevronRight size={12} />
                            )}
                          </button>
                          <FolderIcon size={14} className="muted-icon" />
                          <span className="tree-label">{folder.name}</span>
                          {folder.isPrivate && (
                            <Lock size={11} className="lock-icon" />
                          )}
                          <div
                            className="tree-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {folderCanShare && (
                              <>
                                <button
                                  className="icon-btn-xs"
                                  title="Rename Folder"
                                  onClick={() => {
                                    const next = window.prompt('Rename Folder', folder.name);
                                    if (next && next.trim() && next.trim() !== folder.name) {
                                      onRenameFolder(folder.id, next.trim());
                                    }
                                  }}
                                >
                                  <Pencil size={11} />
                                </button>
                                <button
                                  className="icon-btn-xs"
                                  title="Duplicate Folder"
                                  onClick={() => onDuplicateFolder(folder.id)}
                                >
                                  <Copy size={11} />
                                </button>
                                <button
                                  className="icon-btn-xs"
                                  title="Share Folder"
                                  onClick={() =>
                                    onOpenShare('folder', folder.id, folder.name)
                                  }
                                >
                                  <Share2 size={11} />
                                </button>
                                <button
                                  className="icon-btn-xs danger"
                                  title="Delete Folder"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Delete Folder "${folder.name}" and all lists and tasks inside it?`
                                      )
                                    ) {
                                      onDeleteFolder(folder.id);
                                    }
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              </>
                            )}
                            {folderCanCreateList && (
                              <button
                                className="icon-btn-xs"
                                title="New List in Folder"
                                onClick={() => onOpenCreateList(space.id, folder.id)}
                              >
                                <Plus size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        {fExpanded && (
                          <div className="tree-folder-lists">
                            {folderLists.map((list) => {
                              const listAccess = effectivePermissions.lists[list.id];
                              const listCanShare = canFullEdit(listAccess);
                              const isListSelected =
                                selection.type === 'list' && selection.listId === list.id;
                              const taskCount = data.tasks.filter(
                                (t) => t.listId === list.id
                              ).length;

                              return (
                                <div
                                  key={list.id}
                                  className={`tree-row tree-list-row ${isListSelected ? 'active' : ''}`}
                                  onClick={() =>
                                    onSelect({
                                      type: 'list',
                                      spaceId: space.id,
                                      folderId: folder.id,
                                      listId: list.id,
                                    })
                                  }
                                >
                                  <ListIcon size={13} className="muted-icon" />
                                  <span className="tree-label">{list.name}</span>
                                  {list.isPrivate && (
                                    <Lock size={11} className="lock-icon" />
                                  )}
                                  <span className="tree-count">{taskCount}</span>
                                  {listCanShare && (
                                    <div
                                      className="tree-actions"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        className="icon-btn-xs"
                                        title="Rename List"
                                        onClick={() => {
                                          const next = window.prompt('Rename List', list.name);
                                          if (next && next.trim() && next.trim() !== list.name) {
                                            onRenameList(list.id, next.trim());
                                          }
                                        }}
                                      >
                                        <Pencil size={11} />
                                      </button>
                                      <button
                                        className="icon-btn-xs"
                                        title="Duplicate List"
                                        onClick={() => onDuplicateList(list.id)}
                                      >
                                        <Copy size={11} />
                                      </button>
                                      <button
                                        className="icon-btn-xs"
                                        title="Share List"
                                        onClick={() =>
                                          onOpenShare('list', list.id, list.name)
                                        }
                                      >
                                        <Share2 size={11} />
                                      </button>
                                      <button
                                        className="icon-btn-xs danger"
                                        title="Delete List"
                                        onClick={() => {
                                          if (
                                            window.confirm(
                                              `Delete List "${list.name}" and all tasks inside it?`
                                            )
                                          ) {
                                            onDeleteList(list.id);
                                          }
                                        }}
                                      >
                                        <Trash2 size={11} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Folderless Lists */}
                  {folderlessLists.map((list) => {
                    const listAccess = effectivePermissions.lists[list.id];
                    const listCanShare = canFullEdit(listAccess);
                    const isListSelected =
                      selection.type === 'list' && selection.listId === list.id;
                    const taskCount = data.tasks.filter(
                      (t) => t.listId === list.id
                    ).length;

                    return (
                      <div
                        key={list.id}
                        className={`tree-row tree-list-row tree-list-root ${isListSelected ? 'active' : ''}`}
                        onClick={() =>
                          onSelect({
                            type: 'list',
                            spaceId: space.id,
                            folderId: null,
                            listId: list.id,
                          })
                        }
                      >
                        <ListIcon size={13} className="muted-icon" />
                        <span className="tree-label">{list.name}</span>
                        {list.isPrivate && <Lock size={11} className="lock-icon" />}
                        <span className="tree-count">{taskCount}</span>
                        {listCanShare && (
                          <div
                            className="tree-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              className="icon-btn-xs"
                              title="Rename List"
                              onClick={() => {
                                const next = window.prompt('Rename List', list.name);
                                if (next && next.trim() && next.trim() !== list.name) {
                                  onRenameList(list.id, next.trim());
                                }
                              }}
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              className="icon-btn-xs"
                              title="Duplicate List"
                              onClick={() => onDuplicateList(list.id)}
                            >
                              <Copy size={11} />
                            </button>
                            <button
                              className="icon-btn-xs"
                              title="Share List"
                              onClick={() => onOpenShare('list', list.id, list.name)}
                            >
                              <Share2 size={11} />
                            </button>
                            <button
                              className="icon-btn-xs danger"
                              title="Delete List"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete List "${list.name}" and all tasks inside it?`
                                  )
                                ) {
                                  onDeleteList(list.id);
                                }
                              }}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>}
    </aside>
    </>
  );
};
