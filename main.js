// --- CONFIGURATION & STATE ---
const CONFIG = {
    bgInterval: 8000,
    baseWidth: 1920,
    baseHeight: 1080,
    apiBase: '/api',
    // Default backgrounds
    defaultBgs: [
        { type: 'video', url: '/Backgrounds/TestVideo.mp4' },
    ]
};

// In-memory JWT (never persisted to localStorage)
let authToken = null;
let bgSliderInterval = null;
let editingAnnId = null;
let editingTickerId = null;
let editingBirthdayId = null;

const lastSnapshots = {
    announcements: '',
    menu: '',
    birthday: '',
    ticker: '',
};

let state = {
    announcements: [],
    menu: [],       // Array of { name, item } for weekly display
    ticker: [],     // Array of { id, message }
    events: [],     // Background media
    birthday: [],   // Array of { id, title, content }
    isLoggedIn: false
};

function formatLocalDate(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// --- DOM ELEMENTS ---
const container = document.getElementById('full-screen-container');
const clockEl = document.getElementById('clock');
const dateEl = document.getElementById('date');
const annContainer = document.getElementById('announcements-container');
const menuContainer = document.getElementById('menu-container');
const mediaContainer = document.getElementById('bg-media-container');
const birthdayContainer = document.getElementById('birthday-container');

const headerAuthBox = document.getElementById('header-auth-box');
const loginTrigger = document.getElementById('login-trigger');
const panelTrigger = document.getElementById('panel-trigger');
const authModal = document.getElementById('auth-modal');
const adminModal = document.getElementById('admin-modal');
const loginForm = document.getElementById('login-form');
const logoutBtn = document.getElementById('logout-btn');
const closeAuth = document.getElementById('close-auth');
const closeAdmin = document.getElementById('close-admin');

// Admin Elements
const annTitleInput = document.getElementById('ann-title');
const annContentInput = document.getElementById('ann-content');
const addAnnBtn = document.getElementById('add-ann-btn');
const adminAnnList = document.getElementById('admin-ann-list');
const adminMenuList = document.getElementById('admin-menu-list');
const adminMediaList = document.getElementById('admin-media-list');
const saveMenuBtn = document.getElementById('save-menu-btn');

// Media Inputs
const mediaTitleInput = document.getElementById('media-title');
const mediaUrlInput = document.getElementById('media-url');
const mediaTypeSelect = document.getElementById('media-type');
const addMediaBtn = document.getElementById('add-media-btn');

const tickerMessageInput = document.getElementById('ticker-message');
const addTickerBtn = document.getElementById('add-ticker-btn');
const adminTickerList = document.getElementById('admin-ticker-list');

// Birthday Admin Elements
const birthdayTitleInput = document.getElementById('birthday-title');
const birthdayContentInput = document.getElementById('birthday-content');
const addBirthdayBtn = document.getElementById('add-birthday-btn');
const adminBirthdayList = document.getElementById('admin-birthday-list');

// --- API HELPERS ---

/**
 * Wraps fetch with JSON defaults and optional Bearer token.
 */
async function apiFetch(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
    }
    const res = await fetch(`${CONFIG.apiBase}${path}`, { ...options, headers });
    
    if (res.status === 204) return null;

    const contentType = res.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
        const data = await res.json();
        if (!res.ok) {
            if (res.status === 401 && path !== '/auth/login') {
                authToken = null;
                state.isLoggedIn = false;
                if (adminModal) adminModal.classList.add('hidden');
                if (authModal) authModal.classList.remove('hidden');
                renderAll();
                throw Object.assign(new Error('Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.'), { status: 401 });
            }
            const validationMsg = Array.isArray(data.errors)
                ? data.errors.map(e => e.msg).join(', ')
                : null;
            throw Object.assign(new Error(data.error || validationMsg || 'API hatası'), { status: res.status });
        }
        return data;
    } else {
        // Not JSON - probably a server crash or Vercel error page
        const text = await res.text();
        if (!res.ok) {
            console.error('Non-JSON Error Response:', text);
            throw Object.assign(new Error('Sunucu hatası oluştu (JSON olmayan yanıt). Veritabanı bağlantınızı ve ortam değişkenlerinizi kontrol edin.'), { status: res.status });
        }
        return text;
    }
}

/**
 * Load public display data from the API and update state.
 */
async function loadDisplayData(forceAdminRender = false) {
    const [annRes, menuRes, tickerRes, eventsRes, birthdayRes] = await Promise.allSettled([
        apiFetch('/announcements/active'),
        apiFetch('/menu/week'),
        apiFetch('/ticker/active'),
        apiFetch('/events/active'),
        apiFetch('/birthday/active'),
    ]);

    if (annRes.status === 'fulfilled') {
        state.announcements = annRes.value.map(a => ({ id: a.id, title: a.title, content: a.content }));
    } else {
        console.warn('Could not load announcements:', annRes.reason?.message);
    }

    if (menuRes.status === 'fulfilled') {
        const weekMenu = menuRes.value;
        const days = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'];

        // 1. Get this week's Monday (local time)
        const now = new Date();
        const monday = new Date(now);
        monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
        monday.setHours(0, 0, 0, 0);

        // 2. Map existing data to a local date string key "YYYY-MM-DD"
        const menuMap = {};
        weekMenu.forEach(row => {
            const iso = formatLocalDate(row.date);
            menuMap[iso] = row;
        });

        // 3. Build fixed 5-day structure
        state.menu = days.map((dayName, i) => {
            const d = new Date(monday);
            d.setDate(monday.getDate() + i);
            const iso = formatLocalDate(d);
            const row = menuMap[iso];
            const items = row ? [row.soup, row.main_course, row.side_dish, row.dessert].filter(Boolean).join(', ') : '';

            return {
                id: row ? row.id : null,
                date: iso,
                name: dayName,
                item: items || 'Menü Belirtilmedi'
            };
        });
    } else {
        console.warn('Could not load menu:', menuRes.reason?.message);
    }

    if (tickerRes.status === 'fulfilled') {
        state.ticker = tickerRes.value.map(t => ({ id: t.id, message: t.message }));
        updateTickerDisplay();
    } else {
        console.warn('Could not load ticker:', tickerRes.reason?.message);
    }

    if (eventsRes.status === 'fulfilled') {
        const oldEventsStr = JSON.stringify(state.events);
        state.events = eventsRes.value.map(e => ({ id: e.id, title: e.title, url: e.media_url, type: e.media_type }));

        // Only re-init if media changed to avoid flickering
        if (JSON.stringify(state.events) !== oldEventsStr) {
            CONFIG.defaultBgs = state.events.map(e => ({ type: e.type, url: e.url }));
            initBackgrounds();
        }
    } else {
        console.warn('Could not load events:', eventsRes.reason?.message);
    }

    if (birthdayRes.status === 'fulfilled') {
        state.birthday = birthdayRes.value.map(b => ({ id: b.id, title: b.title, content: b.content }));
    } else {
        console.warn('Could not load birthdays:', birthdayRes.reason?.message);
    }

    renderAll({ forceAdminRender });
}

// --- INITIALIZATION ---
function init() {
    handleScaling();
    window.addEventListener('resize', () => {
        handleScaling();
        updateMarqueeTiming();
    });
    document.addEventListener('fullscreenchange', handleFullscreenUI);

    updateClock();
    setInterval(updateClock, 1000);
    updateMarqueeTiming();

    initBackgrounds();
    setupEventListeners();

    // Load data from API
    loadDisplayData();

    // Refresh display data every 60 seconds
    setInterval(() => loadDisplayData(false), 60_000);
}

// --- CORE LOGIC ---
/**
 * Detects if a URL is a YouTube link and returns the embed URL if it is.
 */
function getYoutubeEmbedUrl(url) {
    if (!url) return null;
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    if (match && match[2].length === 11) {
        const videoId = match[2];
        return `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=0&loop=1&playlist=${videoId}&controls=0&showinfo=0&rel=0&iv_load_policy=3&modestbranding=1&enablejsapi=1`;
    }
    return null;
}

function handleScaling() {
    // Layout is now fluid via CSS (100vw/100vh)
    // No JS scaling needed unless we want to maintain a specific internal ratio
}

function handleFullscreenUI() {
    if (document.fullscreenElement) {
        if (headerAuthBox) headerAuthBox.classList.add('hidden');
    } else {
        if (headerAuthBox) headerAuthBox.classList.remove('hidden');
    }
}

function updateClock() {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    dateEl.textContent = now.toLocaleDateString('tr-TR', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
}

function initBackgrounds() {
    mediaContainer.innerHTML = '';

    if (!CONFIG.defaultBgs || CONFIG.defaultBgs.length === 0) {
        console.warn("No backgrounds configured.");
        return;
    }

    // Check for video first
    const videoFile = CONFIG.defaultBgs.find(b => b.type === 'video');

    if (videoFile) {
        const ytUrl = getYoutubeEmbedUrl(videoFile.url);

        if (ytUrl) {
            // YouTube Handler
            const iframe = document.createElement('iframe');
            iframe.src = ytUrl;
            iframe.className = 'bg-video active';
            iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
            iframe.frameBorder = '0';
            iframe.style.pointerEvents = 'none'; // Prevent interaction
            mediaContainer.appendChild(iframe);
        } else {
            // Native Video Handler
            const video = document.createElement('video');
            video.src = videoFile.url;
            video.autoplay = true;
            video.muted = false;
            video.loop = true;
            video.playsInline = true;
            video.className = 'bg-video active';
            mediaContainer.appendChild(video);
        }
    } else {
        CONFIG.defaultBgs.forEach((bg, index) => {
            const img = document.createElement('img');
            img.src = bg.url;
            img.className = `bg-slide ${index === 0 ? 'active' : ''}`;
            img.onerror = () => console.error(`Failed to load background: ${bg.url}`);
            mediaContainer.appendChild(img);
        });

        if (CONFIG.defaultBgs.length > 1) {
            startBgSlider();
        }
    }
}

function startBgSlider() {
    if (bgSliderInterval) {
        clearInterval(bgSliderInterval);
        bgSliderInterval = null;
    }
    let current = 0;
    const slides = document.querySelectorAll('.bg-slide');
    if (slides.length < 2) return;
    bgSliderInterval = setInterval(() => {
        slides[current].classList.remove('active');
        current = (current + 1) % slides.length;
        slides[current].classList.add('active');
    }, CONFIG.bgInterval);
}

function updateMarqueeTiming() {
    const marqueeContainer = document.querySelector('.marquee-container');
    const marquee = document.querySelector('.marquee-content');
    if (!marqueeContainer || !marquee) return;

    const containerWidth = marqueeContainer.clientWidth || window.innerWidth;
    const contentWidth = marquee.scrollWidth || 1000;
    const totalDistance = containerWidth + contentWidth;
    // Calm, readable scroll speed (~65 px/sec)
    const duration = Math.max(20, Math.round(totalDistance / 65));

    marquee.style.setProperty('--marquee-start', `${containerWidth}px`);
    marquee.style.setProperty('--marquee-duration', `${duration}s`);
}

function updateTickerDisplay() {
    const marquee = document.querySelector('.marquee-content');
    if (!marquee || state.ticker.length === 0) return;
    const tickerSnapshot = JSON.stringify(state.ticker);
    if (tickerSnapshot === lastSnapshots.ticker) return;
    lastSnapshots.ticker = tickerSnapshot;

    marquee.innerHTML = state.ticker
        .map(t => `<span>${escapeHtml(t.message)}</span><span>•</span>`)
        .join('');
    requestAnimationFrame(updateMarqueeTiming);
}

function renderAll({ forceAdminRender = false } = {}) {
    // 1. Announcements
    const annSnapshot = JSON.stringify(state.announcements);
    if (annSnapshot !== lastSnapshots.announcements) {
        lastSnapshots.announcements = annSnapshot;
        annContainer.innerHTML = state.announcements.map((ann, index) => `
        <div class="announcement-card" style="animation: slideIn 0.5s ease forwards; animation-delay: ${Math.min(index, 5) * 0.08}s">
          <h3>${escapeHtml(ann.title)}</h3>
          <p>${escapeHtml(ann.content)}</p>
        </div>
      `).join('');
    }

    // 2. Menu Items
    const menuSnapshot = JSON.stringify(state.menu);
    if (menuSnapshot !== lastSnapshots.menu) {
        lastSnapshots.menu = menuSnapshot;
        menuContainer.innerHTML = state.menu.map(item => `
        <div class="menu-item">
          <span class="day-name">${escapeHtml(item.name)}</span>
          <span class="item-desc">${escapeHtml(item.item)}</span>
        </div>
      `).join('');
    }

    // 3. Birthday
    const birthdaySnapshot = JSON.stringify(state.birthday);
    if (birthdaySnapshot !== lastSnapshots.birthday) {
        lastSnapshots.birthday = birthdaySnapshot;
        birthdayContainer.innerHTML = state.birthday.map((b, index) => `
        <div class="birthday-card" style="animation: slideIn 0.5s ease forwards; animation-delay: ${Math.min(index, 5) * 0.08}s">
          <h4>${escapeHtml(b.title)}</h4>
          <p>${escapeHtml(b.content)}</p>
        </div>
      `).join('');
    }

    // 4. Admin UI Sync
    if (state.isLoggedIn) {
        document.body.classList.add('admin-mode');
        loginTrigger.classList.add('hidden');
        panelTrigger.classList.remove('hidden');
        const isAdminOpen = adminModal && !adminModal.classList.contains('hidden');
        if (forceAdminRender || !isAdminOpen) {
            renderAdminLists();
        }
    } else {
        document.body.classList.remove('admin-mode');
        loginTrigger.classList.remove('hidden');
        panelTrigger.classList.add('hidden');
    }
}

function renderAdminLists() {
    adminAnnList.innerHTML = state.announcements.map(ann => `
    <div class="admin-item">
      <div class="info">
        <h4>${escapeHtml(ann.title)}</h4>
      </div>
      <div class="admin-item-actions">
        <button class="btn-edit edit-ann-btn" data-id="${ann.id}">Düzenle</button>
        <button class="btn-danger delete-ann-btn" data-id="${ann.id}">Sil</button>
      </div>
    </div>
  `).join('');

    adminMenuList.innerHTML = state.menu.map((item, index) => `
    <div style="margin-bottom: 20px; background: rgba(255,255,255,0.05); padding: 15px; border-radius: 10px;">
      <input type="hidden" class="menu-id-input" data-index="${index}" value="${item.id || ''}">
      <input type="hidden" class="menu-date-input" data-index="${index}" value="${item.date}">
      <div style="margin-bottom:10px; font-weight:700; color: var(--accent); font-size: 1.1rem;">${escapeHtml(item.name)} <small style="opacity:0.6; font-weight:400;">(${item.date})</small></div>
      <input type="text" class="menu-item-input" data-index="${index}" value="${item.id ? escapeHtml(item.item) : ''}" placeholder="Çorba, Ana Yemek, Yan Yemek, Tatlı" style="margin-bottom:0">
    </div>
  `).join('');

    adminMediaList.innerHTML = state.events.map(ev => `
    <div class="admin-item">
      <div class="info">
        <h4>${escapeHtml(ev.title)} (${escapeHtml(ev.type)})</h4>
        <small style="opacity: 0.6; word-break: break-all;">${escapeHtml(ev.url)}</small>
      </div>
      <button class="btn-danger delete-media-btn" data-id="${ev.id}">Sil</button>
    </div>
  `).join('');

    adminTickerList.innerHTML = state.ticker.map(t => `
    <div class="admin-item">
      <div class="info">
        <p>${escapeHtml(t.message)}</p>
      </div>
      <div class="admin-item-actions">
        <button class="btn-edit edit-ticker-btn" data-id="${t.id}">Düzenle</button>
        <button class="btn-danger delete-ticker-btn" data-id="${t.id}">Sil</button>
      </div>
    </div>
  `).join('');

    adminBirthdayList.innerHTML = state.birthday.map(b => `
    <div class="admin-item">
      <div class="info">
        <h4>${escapeHtml(b.title)}</h4>
      </div>
      <div class="admin-item-actions">
        <button class="btn-edit edit-birthday-btn" data-id="${b.id}">Düzenle</button>
        <button class="btn-danger delete-birthday-btn" data-id="${b.id}">Sil</button>
      </div>
    </div>
  `).join('');

    document.querySelectorAll('.edit-ann-btn').forEach(btn => {
        btn.onclick = (e) => {
            const id = e.currentTarget.dataset.id;
            const ann = state.announcements.find(a => a.id === id);
            if (!ann) return;
            editingAnnId = id;
            annTitleInput.value = ann.title;
            annContentInput.value = ann.content;
            addAnnBtn.textContent = 'Duyuruyu Güncelle';
            annTitleInput.focus();
        };
    });

    document.querySelectorAll('.delete-ann-btn').forEach(btn => {
        btn.onclick = async (e) => {
            const id = e.currentTarget.dataset.id;
            try {
                await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
                if (editingAnnId === id) {
                    editingAnnId = null;
                    annTitleInput.value = '';
                    annContentInput.value = '';
                    addAnnBtn.textContent = 'Duyuru Ekle';
                }
                state.announcements = state.announcements.filter(a => a.id !== id);
                renderAll({ forceAdminRender: true });
            } catch (err) {
                alert('Duyuru silinemedi: ' + err.message);
            }
        };
    });

    document.querySelectorAll('.delete-media-btn').forEach(btn => {
        btn.onclick = async (e) => {
            const id = e.currentTarget.dataset.id;
            if (!confirm('Bu medyayı silmek istediğinize emin misiniz?')) return;
            try {
                await apiFetch(`/events/${id}`, { method: 'DELETE' });
                await loadDisplayData(true);
            } catch (err) {
                alert('Medya silinemedi: ' + err.message);
            }
        };
    });

    document.querySelectorAll('.edit-ticker-btn').forEach(btn => {
        btn.onclick = (e) => {
            const id = e.currentTarget.dataset.id;
            const t = state.ticker.find(item => item.id === id);
            if (!t) return;
            editingTickerId = id;
            tickerMessageInput.value = t.message;
            addTickerBtn.textContent = 'Mesajı Güncelle';
            tickerMessageInput.focus();
        };
    });

    document.querySelectorAll('.delete-ticker-btn').forEach(btn => {
        btn.onclick = async (e) => {
            const id = e.currentTarget.dataset.id;
            if (!confirm('Bu mesajı silmek istediğinize emin misiniz?')) return;
            try {
                await apiFetch(`/ticker/${id}`, { method: 'DELETE' });
                if (editingTickerId === id) {
                    editingTickerId = null;
                    tickerMessageInput.value = '';
                    addTickerBtn.textContent = 'Mesaj Ekle';
                }
                await loadDisplayData(true);
            } catch (err) {
                alert('Mesaj silinemedi: ' + err.message);
            }
        };
    });

    document.querySelectorAll('.edit-birthday-btn').forEach(btn => {
        btn.onclick = (e) => {
            const id = e.currentTarget.dataset.id;
            const b = state.birthday.find(item => item.id === id);
            if (!b) return;
            editingBirthdayId = id;
            birthdayTitleInput.value = b.title;
            birthdayContentInput.value = b.content;
            addBirthdayBtn.textContent = 'Güncelle';
            birthdayTitleInput.focus();
        };
    });

    document.querySelectorAll('.delete-birthday-btn').forEach(btn => {
        btn.onclick = async (e) => {
            const id = e.currentTarget.dataset.id;
            if (!confirm('Bu girişi silmek istediğinize emin misiniz?')) return;
            try {
                await apiFetch(`/birthday/${id}`, { method: 'DELETE' });
                if (editingBirthdayId === id) {
                    editingBirthdayId = null;
                    birthdayTitleInput.value = '';
                    birthdayContentInput.value = '';
                    addBirthdayBtn.textContent = 'Ekle';
                }
                await loadDisplayData(true);
            } catch (err) {
                alert('Doğum günü girişi silinemedi: ' + err.message);
            }
        };
    });
}

// --- EVENT LISTENERS ---

function setupEventListeners() {
    if (!loginTrigger) return console.error("CRITICAL: Login trigger not found!");

    loginTrigger.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        authModal.classList.remove('hidden');
    });

    panelTrigger.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        renderAdminLists();
        adminModal.classList.remove('hidden');
    });

    closeAuth.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        authModal.classList.add('hidden');
    });

    closeAdmin.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        adminModal.classList.add('hidden');
    });

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;

        try {
            const data = await apiFetch('/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username, password }),
            });
            authToken = data.token;
            state.isLoggedIn = true;
            authModal.classList.add('hidden');
            renderAll({ forceAdminRender: true });
            adminModal.classList.remove('hidden');
        } catch (err) {
            alert('Hatalı giriş! ' + (err.message || ''));
        }
    });

    logoutBtn.onclick = () => {
        authToken = null;
        state.isLoggedIn = false;
        editingAnnId = null;
        editingTickerId = null;
        editingBirthdayId = null;
        adminModal.classList.add('hidden');
        renderAll();
    };

    addAnnBtn.onclick = async () => {
        const title = annTitleInput.value.trim();
        const content = annContentInput.value.trim();
        if (!title || !content) {
            alert('Lütfen duyuru başlığı ve içeriğini girin.');
            return;
        }

        try {
            if (editingAnnId) {
                await apiFetch(`/announcements/${editingAnnId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ title, content }),
                });
                editingAnnId = null;
                addAnnBtn.textContent = 'Duyuru Ekle';
            } else {
                await apiFetch('/announcements', {
                    method: 'POST',
                    body: JSON.stringify({ title, content }),
                });
            }
            annTitleInput.value = '';
            annContentInput.value = '';
            await loadDisplayData(true);
        } catch (err) {
            alert('Duyuru kaydedilemedi: ' + err.message);
        }
    };

    saveMenuBtn.onclick = async () => {
        const idInputs = document.querySelectorAll('.menu-id-input');
        const dateInputs = document.querySelectorAll('.menu-date-input');
        const itemInputs = document.querySelectorAll('.menu-item-input');

        const updates = [];
        idInputs.forEach((input, index) => {
            const id = input.value;
            const date = dateInputs[index].value;
            const rawItem = itemInputs[index].value.trim();

            // Skip days that don't exist in DB yet and were left blank
            if (!id && !rawItem) return;

            const parts = rawItem ? rawItem.split(',').map(s => s.trim()) : [];
            updates.push({
                id,
                date,
                soup: parts[0] || null,
                main_course: parts[1] || null,
                side_dish: parts[2] || null,
                dessert: parts[3] || null,
            });
        });

        if (updates.length === 0) {
            alert('Kaydedilecek bir menü değişikliği bulunamadı.');
            return;
        }

        try {
            await Promise.all(updates.map(u => {
                const body = {
                    soup: u.soup,
                    main_course: u.main_course,
                    side_dish: u.side_dish,
                    dessert: u.dessert,
                };

                if (u.id) {
                    return apiFetch(`/menu/${u.id}`, {
                        method: 'PUT',
                        body: JSON.stringify(body),
                    });
                } else {
                    return apiFetch(`/menu`, {
                        method: 'POST',
                        body: JSON.stringify({ ...body, date: u.date }),
                    });
                }
            }));
            await loadDisplayData(true);
            alert('Menü Kaydedildi!');
        } catch (err) {
            alert('Menü kaydedilemedi: ' + err.message);
        }
    };

    addMediaBtn.onclick = async () => {
        const title = mediaTitleInput.value.trim();
        const url = mediaUrlInput.value.trim();
        const type = mediaTypeSelect.value;
        if (!title || !url) {
            alert('Lütfen medya başlığı ve URL girin.');
            return;
        }

        try {
            await apiFetch('/events', {
                method: 'POST',
                body: JSON.stringify({ title, media_url: url, media_type: type, is_active: true }),
            });
            mediaTitleInput.value = '';
            mediaUrlInput.value = '';
            await loadDisplayData(true);
        } catch (err) {
            alert('Medya eklenemedi: ' + err.message);
        }
    };

    addTickerBtn.onclick = async () => {
        const message = tickerMessageInput.value.trim();
        if (!message) {
            alert('Lütfen alt yazı mesajını girin.');
            return;
        }

        try {
            if (editingTickerId) {
                await apiFetch(`/ticker/${editingTickerId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ message }),
                });
                editingTickerId = null;
                addTickerBtn.textContent = 'Mesaj Ekle';
            } else {
                await apiFetch('/ticker', {
                    method: 'POST',
                    body: JSON.stringify({ message, is_active: true }),
                });
            }
            tickerMessageInput.value = '';
            await loadDisplayData(true);
        } catch (err) {
            alert('Mesaj kaydedilemedi: ' + err.message);
        }
    };

    addBirthdayBtn.onclick = async () => {
        const title = birthdayTitleInput.value.trim();
        const content = birthdayContentInput.value.trim();
        if (!title || !content) {
            alert('Lütfen başlık ve isim/mesaj alanlarını doldurun.');
            return;
        }

        try {
            if (editingBirthdayId) {
                await apiFetch(`/birthday/${editingBirthdayId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ title, content }),
                });
                editingBirthdayId = null;
                addBirthdayBtn.textContent = 'Ekle';
            } else {
                await apiFetch('/birthday', {
                    method: 'POST',
                    body: JSON.stringify({ title, content, is_active: true }),
                });
            }
            birthdayTitleInput.value = '';
            birthdayContentInput.value = '';
            await loadDisplayData(true);
        } catch (err) {
            alert('Doğum günü girişi kaydedilemedi: ' + err.message);
        }
    };

    // Global click for fullscreen and unmuted video play
    document.addEventListener('click', (e) => {
        // Ignore if logged in or clicking inside a modal or admin panel
        if (state.isLoggedIn) return;
        if (e.target.closest('.modal-overlay') || e.target.closest('.admin-panel-content') || e.target.closest('.auth-box')) return;

        // Try to play any video in the media container (if unmuted autoplay was blocked)
        const activeVideos = mediaContainer.querySelectorAll('video');
        activeVideos.forEach(v => v.play().catch(err => console.warn("Video play failed:", err)));

        // For YouTube frames, send play command
        const activeIframes = mediaContainer.querySelectorAll('iframe');
        activeIframes.forEach(f => {
            f.contentWindow.postMessage('{"event":"command","func":"playVideo","args":""}', '*');
            f.contentWindow.postMessage('{"event":"command","func":"unMute","args":""}', '*');
        });

        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => { });
        }
    });
}

init();
