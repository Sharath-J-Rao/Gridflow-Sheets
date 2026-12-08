import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Clock,
  Columns,
  Folder as FolderIcon,
  Kanban,
  Layers,
  List as ListIcon,
  Moon,
  Plus,
  Search,
  Sun,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { BootstrapPayload, NavSelection, ViewMode } from '../types';

interface CommandPaletteProps {
  data: BootstrapPayload;
  viewMode: ViewMode;
  theme: 'light' | 'dark';
  canCreateTask: boolean;
  onClose: () => void;
  onSelectNav: (nav: NavSelection) => void;
  onOpenTask: (taskId: string) => void;
  onChangeView: (v: ViewMode) => void;
  onToggleTheme: () => void;
  onOpenNewTask: () => void;
  onOpenTimesheet: () => void;
  onOpenColumns: () => void;
  onOpenStatuses: () => void;
  onOpenMembers: () => void;
}

interface PaletteItem {
  id: string;
  category: 'Action' | 'Task' | 'Space' | 'Folder' | 'List';
  label: string;
  hint?: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  data,
  viewMode,
  theme,
  canCreateTask,
  onClose,
  onSelectNav,
  onOpenTask,
  onChangeView,
  onToggleTheme,
  onOpenNewTask,
  onOpenTimesheet,
  onOpenColumns,
  onOpenStatuses,
  onOpenMembers,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    // Actions
    if (canCreateTask) {
      items.push({
        id: 'act-new-task',
        category: 'Action',
        label: 'Create New Task',
        hint: 'Action',
        keywords: 'create new add task',
        icon: <Plus size={14} />,
        run: () => {
          onClose();
          onOpenNewTask();
        },
      });
    }

    items.push({
      id: 'act-toggle-view',
      category: 'Action',
      label: viewMode === 'list' ? 'Switch to Board View' : 'Switch to List View',
      hint: 'View',
      keywords: 'switch view list board kanban toggle',
      icon: viewMode === 'list' ? <Kanban size={14} /> : <ListIcon size={14} />,
      run: () => {
        onChangeView(viewMode === 'list' ? 'board' : 'list');
        onClose();
      },
    });

    items.push({
      id: 'act-toggle-theme',
      category: 'Action',
      label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      hint: 'Theme',
      keywords: 'dark light mode theme appearance',
      icon: theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
      run: () => {
        onToggleTheme();
        onClose();
      },
    });

    items.push({
      id: 'act-timesheet',
      category: 'Action',
      label: 'Open Timesheet & Workload Report',
      hint: 'Report',
      keywords: 'timesheet workload time report hours',
      icon: <Clock size={14} />,
      run: () => {
        onClose();
        onOpenTimesheet();
      },
    });

    items.push({
      id: 'act-statuses',
      category: 'Action',
      label: 'Manage Status Tags',
      hint: 'Settings',
      keywords: 'status tags workflow',
      icon: <Tag size={14} />,
      run: () => {
        onClose();
        onOpenStatuses();
      },
    });

    items.push({
      id: 'act-columns',
      category: 'Action',
      label: 'Customize Columns & Custom Fields',
      hint: 'Settings',
      keywords: 'columns custom fields table',
      icon: <Columns size={14} />,
      run: () => {
        onClose();
        onOpenColumns();
      },
    });

    items.push({
      id: 'act-members',
      category: 'Action',
      label: 'Open Workspace Members',
      hint: 'Settings',
      keywords: 'members users roles invite team',
      icon: <Users size={14} />,
      run: () => {
        onClose();
        onOpenMembers();
      },
    });

    // Spaces
    for (const space of data.spaces) {
      items.push({
        id: `space-${space.id}`,
        category: 'Space',
        label: space.name,
        hint: 'Space',
        keywords: `space ${space.name}`,
        icon: <Layers size={14} style={{ color: space.color }} />,
        run: () => {
          onSelectNav({ type: 'space', spaceId: space.id });
          onClose();
        },
      });
    }

    // Folders
    for (const folder of data.folders) {
      const space = data.spaces.find((s) => s.id === folder.spaceId);
      items.push({
        id: `folder-${folder.id}`,
        category: 'Folder',
        label: folder.name,
        hint: space ? `${space.name}` : 'Folder',
        keywords: `folder ${folder.name} ${space?.name || ''}`,
        icon: <FolderIcon size={14} />,
        run: () => {
          onSelectNav({ type: 'folder', spaceId: folder.spaceId, folderId: folder.id });
          onClose();
        },
      });
    }

    // Lists
    for (const list of data.lists) {
      const space = data.spaces.find((s) => s.id === list.spaceId);
      items.push({
        id: `list-${list.id}`,
        category: 'List',
        label: list.name,
        hint: space ? `${space.name}` : 'List',
        keywords: `list ${list.name} ${space?.name || ''}`,
        icon: <ListIcon size={14} />,
        run: () => {
          onSelectNav({
            type: 'list',
            spaceId: list.spaceId,
            folderId: list.folderId,
            listId: list.id,
          });
          onClose();
        },
      });
    }

    // Tasks
    for (const task of data.tasks) {
      const list = data.lists.find((l) => l.id === task.listId);
      items.push({
        id: `task-${task.id}`,
        category: 'Task',
        label: task.title,
        hint: list ? `${list.name} · ${task.status}` : task.status,
        keywords: `task ${task.title} ${task.status} ${task.tags.join(' ')} ${list?.name || ''}`,
        icon: <CheckSquare size={14} />,
        run: () => {
          onClose();
          onOpenTask(task.id);
        },
      });
    }

    return items;
  }, [
    data,
    viewMode,
    theme,
    canCreateTask,
    onClose,
    onSelectNav,
    onOpenTask,
    onChangeView,
    onToggleTheme,
    onOpenNewTask,
    onOpenTimesheet,
    onOpenColumns,
    onOpenStatuses,
    onOpenMembers,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return allItems.slice(0, 14);
    }
    const terms = q.split(/\s+/);
    return allItems
      .filter((item) => {
        const hay = `${item.label} ${item.keywords} ${item.category}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 18);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="modal-backdrop cmd-backdrop" onClick={onClose}>
      <div
        className="cmd-palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-label="Command Palette"
      >
        <div className="cmd-input-row">
          <Search size={16} className="muted-icon" />
          <input
            ref={inputRef}
            type="text"
            className="cmd-input"
            placeholder="Jump to task, list, space, or run action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="cmd-results">
          {filtered.length === 0 ? (
            <div className="cmd-empty">No matching tasks, lists, or actions.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`cmd-item ${idx === activeIndex ? 'active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={item.run}
              >
                <span className="cmd-item-icon">{item.icon}</span>
                <span className="cmd-item-label">{item.label}</span>
                {item.hint && <span className="cmd-item-hint">{item.hint}</span>}
              </button>
            ))
          )}
        </div>

        <div className="cmd-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Open / Run</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
};
