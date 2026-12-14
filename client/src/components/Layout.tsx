import { useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import {
  Film, BarChart3, Video, Radio, Brain, Mic, Monitor, Cast,
  Folder, Users, DollarSign, CheckCircle, FileText, LogOut,
  Menu, X, Tv2, MessageSquare, Heart, Trophy, Zap, Star
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const navSections = [
  {
    label: 'Production',
    items: [
      { name: 'Dashboard',     path: '/',            icon: BarChart3,      end: true },
      { name: 'Videos',        path: '/videos',      icon: Video },
      { name: 'Streaming',     path: '/streaming',   icon: Radio },
      { name: 'RTMP Fanout',   path: '/rtmp',        icon: Zap },
    ],
  },
  {
    label: 'AI & Studio',
    items: [
      { name: 'AI Tools',      path: '/ai-tools',    icon: Brain },
      { name: 'Podcast Studio',path: '/podcast',     icon: Mic },
      { name: 'PRISM Live',    path: '/prism',       icon: Monitor },
      { name: 'VDO.Ninja',     path: '/vdo',         icon: Cast },
      { name: 'Steam Deck',    path: '/steam',       icon: Film },
    ],
  },
  {
    label: 'Community',
    items: [
      { name: 'Watch Party',   path: '/watch-party', icon: Tv2 },
      { name: 'Live Chat',     path: '/chat',        icon: MessageSquare },
      { name: 'Tip Jar',       path: '/tips',        icon: Heart },
      { name: 'Leaderboard',   path: '/leaderboard', icon: Trophy },
    ],
  },
  {
    label: 'SeeWhy Live',
    items: [
      { name: 'SeeWhy Live',  path: '/seewhy',    icon: Star },
      { name: 'Workspace',    path: '/dashboard', icon: Radio },
    ],
  },
  {
    label: 'Business',
    items: [
      { name: 'Projects',      path: '/projects',    icon: Folder },
      { name: 'Clients',       path: '/clients',     icon: Users },
      { name: 'Invoices',      path: '/invoices',    icon: DollarSign },
      { name: 'Tasks',         path: '/tasks',       icon: CheckCircle },
      { name: 'Notes',         path: '/notes',       icon: FileText },
    ],
  },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => { logout(); navigate('/login'); };

  return (
    <div className="min-h-screen bg-gradient-dark flex" style={{ backgroundImage: 'linear-gradient(135deg, #1e1b4b 0%, #2d2a6e 25%, #1e3a5f 60%, #0f172a 100%)' }}>
      {/* Sidebar */}
      <aside
        className={`fixed top-0 left-0 h-full transition-all duration-300 z-50 flex flex-col ${
          sidebarOpen ? 'w-60' : 'w-16'
        }`}
        style={{ background: 'linear-gradient(180deg, rgba(30,27,75,0.95) 0%, rgba(15,23,42,0.98) 100%)', borderRight: '1px solid rgba(129,140,248,0.2)' }}
      >
        {/* Logo */}
        <div className="p-4 flex items-center gap-3 flex-shrink-0" style={{ borderBottom: '1px solid rgba(129,140,248,0.15)' }}>
          <div className="p-2 rounded-lg flex-shrink-0" style={{ background: 'linear-gradient(135deg, #667eea, #764ba2)' }}>
            <Film className="w-5 h-5 text-white" />
          </div>
          {sidebarOpen && (
            <div className="min-w-0">
              <h1 className="text-white font-bold text-sm leading-tight">T-Smooth</h1>
              <p className="text-xs truncate" style={{ color: 'rgba(165,180,252,0.6)' }}>Productions</p>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-2">
          {navSections.map(section => (
            <div key={section.label} className="mb-3">
              {sidebarOpen && (
                <p className="text-[10px] uppercase tracking-widest px-2 mb-1" style={{ color: 'rgba(129,140,248,0.5)' }}>{section.label}</p>
              )}
              {section.items.map(item => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={'end' in item ? item.end : false}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2 rounded-lg transition-colors mb-0.5 ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'hover:text-white'
                    }`
                  }
                  style={({ isActive }) => isActive
                    ? { boxShadow: '0 2px 8px rgba(99,102,241,0.3)' }
                    : { color: 'rgba(199,210,254,0.7)' }
                  }
                  onMouseEnter={e => { if (!(e.currentTarget as HTMLAnchorElement).classList.contains('bg-indigo-600')) (e.currentTarget as HTMLAnchorElement).style.background = 'rgba(99,102,241,0.2)'; }}
                  onMouseLeave={e => { if (!(e.currentTarget as HTMLAnchorElement).classList.contains('bg-indigo-600')) (e.currentTarget as HTMLAnchorElement).style.background = ''; }}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {sidebarOpen && <span className="text-sm truncate">{item.name}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* User + Logout */}
        <div className="p-3 flex-shrink-0" style={{ borderTop: '1px solid rgba(129,140,248,0.15)' }}>
          {sidebarOpen && user && (
            <div className="mb-2 px-3 py-2 rounded-lg" style={{ background: 'rgba(30,27,75,0.6)', border: '1px solid rgba(99,102,241,0.2)' }}>
              <p className="text-white font-medium text-xs truncate">{user.name}</p>
              <p className="text-xs truncate" style={{ color: 'rgba(165,180,252,0.5)' }}>{user.email}</p>
            </div>
          )}
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors"
            style={{ color: 'rgba(199,210,254,0.6)' }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(239,68,68,0.15)'; (e.currentTarget as HTMLButtonElement).style.color = '#fca5a5'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = ''; (e.currentTarget as HTMLButtonElement).style.color = 'rgba(199,210,254,0.6)'; }}
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {sidebarOpen && <span className="text-sm">Logout</span>}
          </button>
        </div>

        {/* Toggle */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="absolute -right-3 top-5 text-white p-1 rounded-full transition-colors z-10"
          style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg, #4338ca, #6d28d9)'; }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'linear-gradient(135deg, #4f46e5, #7c3aed)'; }}
        >
          {sidebarOpen ? <X className="w-3 h-3" /> : <Menu className="w-3 h-3" />}
        </button>
      </aside>

      {/* Main Content */}
      <main className={`flex-1 transition-all duration-300 ${sidebarOpen ? 'ml-60' : 'ml-16'} min-h-screen`}>
        <div className="p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
