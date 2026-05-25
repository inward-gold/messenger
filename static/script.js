// ==============================
// Глобальные переменные
// ==============================
let socket = io();
let currentUser = window.currentUser;
let currentChatId = null;
let currentChatType = null;
let currentChatName = '';
let typingTimeout = null;
let messageList = [];
let emojiPickerVisible = false;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

// DOM элементы
const usersListDiv = document.getElementById('users-list');
const groupsListDiv = document.getElementById('groups-list');
const tabUsers = document.getElementById('tab-users');
const tabGroups = document.getElementById('tab-groups');
const messagesDiv = document.getElementById('messages');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const attachFileBtn = document.getElementById('attach-file-btn');
const fileInput = document.getElementById('file-input');
const voiceRecordBtn = document.getElementById('voice-record-btn');
const chatTitle = document.getElementById('chat-title');
const chatStatus = document.getElementById('chat-status');
const typingIndicator = document.getElementById('typing-indicator');
const emojiButton = document.getElementById('emoji-button');
const emojiPicker = document.getElementById('emoji-picker');
const themeToggle = document.getElementById('theme-toggle');
const newGroupBtn = document.getElementById('new-group-btn');
const createGroupBtn = document.getElementById('create-group-btn');
const groupModal = document.getElementById('group-modal');
const groupNameInput = document.getElementById('group-name');
const groupMembersList = document.getElementById('members-list');
const createGroupSubmit = document.getElementById('create-group-submit');
const closeModal = document.querySelector('.close');

// ==============================
// Тема
// ==============================
function setTheme(theme) {
    document.body.className = theme;
    localStorage.setItem('theme', theme);
    if (themeToggle) {
        themeToggle.innerHTML = theme === 'dark' ? '☀️' : '🌙';
    }
}

function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'light') {
        setTheme('light');
    } else {
        setTheme('dark');
    }
}

if (themeToggle) {
    themeToggle.addEventListener('click', () => {
        const newTheme = document.body.className === 'dark' ? 'light' : 'dark';
        setTheme(newTheme);
    });
}
initTheme();

// ==============================
// Эмодзи
// ==============================
const emojis = [
    '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰',
    '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🤩', '🥳', '😏',
    '😒', '😞', '😔', '😟', '😕', '🙁', '☹️', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠',
    '😡', '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗', '🤔', '🤭', '🤫', '🤥',
    '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐',
    '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '🤑', '🤠', '😈', '👿', '👹', '👺', '🤡', '💩', '👻',
    '💀', '☠️', '👽', '👾', '🤖', '🎃', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿', '😾', '👍',
    '👎', '👊', '✊', '🤛', '🤜', '🤞', '✌️', '🤟', '🤘', '👌', '👈', '👉', '👆', '👇', '☝️', '✋',
    '🤚', '🖐️', '🖖', '👋', '🤙', '💪', '🦾', '🖕', '✍️', '🙏', '🦶', '🦷', '🧠', '👀', '👃', '👄'
];

function buildEmojiPicker() {
    if (!emojiPicker) return;
    emojiPicker.innerHTML = '';
    emojis.forEach(emoji => {
        const span = document.createElement('span');
        span.textContent = emoji;
        span.classList.add('emoji-item');
        span.addEventListener('click', () => {
            messageInput.value += emoji;
            messageInput.focus();
            emojiPicker.style.display = 'none';
            emojiPickerVisible = false;
        });
        emojiPicker.appendChild(span);
    });
}
buildEmojiPicker();

if (emojiButton && emojiPicker) {
    emojiButton.addEventListener('click', (e) => {
        e.stopPropagation();
        emojiPicker.style.display = emojiPickerVisible ? 'none' : 'grid';
        emojiPickerVisible = !emojiPickerVisible;
    });
    document.addEventListener('click', (e) => {
        if (!emojiButton.contains(e.target) && !emojiPicker.contains(e.target)) {
            emojiPicker.style.display = 'none';
            emojiPickerVisible = false;
        }
    });
}

// ==============================
// Вкладки
// ==============================
if (tabUsers && tabGroups) {
    tabUsers.addEventListener('click', () => {
        tabUsers.classList.add('active');
        tabGroups.classList.remove('active');
        usersListDiv.style.display = 'block';
        groupsListDiv.style.display = 'none';
    });
    tabGroups.addEventListener('click', () => {
        tabGroups.classList.add('active');
        tabUsers.classList.remove('active');
        usersListDiv.style.display = 'none';
        groupsListDiv.style.display = 'block';
    });
}

// ==============================
// Загрузка сообщений
// ==============================
function loadMessages(chatId, type) {
    fetch(`/api/messages/${chatId}`)
        .then(res => res.json())
        .then(messages => {
            messageList = messages;
            renderMessages(messages);
            const unreadIds = messages
                .filter(m => m.sender_id !== currentUser.id && m.status !== 'read')
                .map(m => m.id);
            if (unreadIds.length) {
                fetch('/api/mark_read', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message_ids: unreadIds })
                });
            }
        });
}

function renderMessages(messages) {
    if (!messagesDiv) return;
    messagesDiv.innerHTML = '';
    messages.forEach(msg => {
        const wrapper = document.createElement('div');
        wrapper.className = 'message-wrapper';
        wrapper.setAttribute('data-id', msg.id);

        const bubble = document.createElement('div');
        bubble.className = msg.sender_id === currentUser.id ? 'message mine' : 'message theirs';

        // Исправлено &&
        if (currentChatType === 'group' && msg.sender_id !== currentUser.id) {
            const sender = document.createElement('div');
            sender.className = 'message-sender';
            // Исправлено ||
            sender.textContent = msg.username || 'Unknown';
            bubble.appendChild(sender);
        }

        if (msg.content) {
            const textSpan = document.createElement('span');
            textSpan.textContent = msg.content;
            bubble.appendChild(textSpan);
        }

        if (msg.file_path) {
            const fileDiv = document.createElement('div');
            fileDiv.className = 'message-file';
            // Исправлены пробелы в свойствах
            if (msg.file_type && msg.file_type.startsWith('image/')) {
                const img = document.createElement('img');
                img.src = `/static/uploads/${msg.file_path}`;
                img.style.maxWidth = '200px'; // Исправлено maxWidth
                img.style.borderRadius = '8px';
                fileDiv.appendChild(img);
            } else if (msg.file_type && msg.file_type.startsWith('audio/')) {
                const audio = document.createElement('audio');
                audio.controls = true;
                audio.src = `/static/uploads/${msg.file_path}`; // Исправлено file_path
                fileDiv.appendChild(audio);
            } else {
                const link = document.createElement('a');
                link.href = `/static/uploads/${msg.file_path}`; // Исправлено file_path
                link.target = '_blank';
                link.textContent = `📎 ${msg.file_path.split('_').pop()}`;
                fileDiv.appendChild(link);
            }
            bubble.appendChild(fileDiv); // Исправлено appendChild
        }

        if (msg.sender_id === currentUser.id) {
            const statusSpan = document.createElement('span');
            statusSpan.className = 'message-status';
            if (msg.status === 'read') statusSpan.textContent = '✓✓';
            else if (msg.status === 'delivered') statusSpan.textContent = '✓✓';
            else statusSpan.textContent = '✓';
            bubble.appendChild(statusSpan);
        }

        wrapper.appendChild(bubble);
        messagesDiv.appendChild(wrapper);
    });
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function addMessageToChat(msg) {
    messageList.push(msg);
    renderMessages(messageList);
}

// ==============================
// Отправка сообщения
// ==============================
function sendMessage(content, filePath = null, fileType = null) {
    if (!currentChatId) return;
    const payload = {
        receiver_id: currentChatType === 'user' ? currentChatId : null,
        group_id: currentChatType === 'group' ? currentChatId : null,
        content: content || '',
        file_path: filePath,
        file_type: fileType
    };
    fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }).then(() => {
        if (content) messageInput.value = '';
    });
}

if (sendBtn) {
    sendBtn.addEventListener('click', () => {
        const text = messageInput.value.trim();
        if (text) sendMessage(text);
    });
}

if (messageInput) {
    messageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage(messageInput.value.trim());
    });
}

// Индикатор набора текста
if (messageInput) {
    messageInput.addEventListener('input', () => {
        if (!currentChatId) return;
        if (typingTimeout) clearTimeout(typingTimeout);
        socket.emit('typing', { chat_id: currentChatId, is_typing: true });
        typingTimeout = setTimeout(() => {
            socket.emit('typing', { chat_id: currentChatId, is_typing: false });
        }, 1000);
    });
}

function showTypingIndicator(userId, isTyping) {
    if (typingIndicator) {
        typingIndicator.textContent = isTyping ? `${userId === currentChatId ? 'User' : 'Someone'} is typing...` : '';
    }
}

// ==============================
// Файлы и голосовые
// ==============================
if (attachFileBtn && fileInput) {
    attachFileBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const formData = new FormData();
        formData.append('file', file);
        const resp = await fetch('/upload_file', { method: 'POST', body: formData });
        const data = await resp.json();
        if (data.success) {
            sendMessage('', data.file_path, data.file_type);
        }
        fileInput.value = '';
    });
}

if (voiceRecordBtn) {
    voiceRecordBtn.addEventListener('click', async () => {
        if (isRecording) {
            if (mediaRecorder) mediaRecorder.stop();
            isRecording = false;
            voiceRecordBtn.textContent = '🎙️';
        } else {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                mediaRecorder = new MediaRecorder(stream);
                audioChunks = [];
                mediaRecorder.ondataavailable = event => audioChunks.push(event.data);
                mediaRecorder.onstop = () => {
                    const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                    const audioFile = new File([audioBlob], 'voice.webm', { type: 'audio/webm' });
                    const formData = new FormData();
                    formData.append('file', audioFile);
                    fetch('/upload_file', { method: 'POST', body: formData })
                        .then(res => res.json())
                        .then(data => {
                            if (data.success) sendMessage('', data.file_path, data.file_type);
                        });
                    stream.getTracks().forEach(track => track.stop());
                };
                mediaRecorder.start();
                isRecording = true;
                voiceRecordBtn.textContent = '⏹️';
                setTimeout(() => {
                    if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
                    isRecording = false;
                    voiceRecordBtn.textContent = '🎙️';
                }, 30000);
            } catch (err) {
                console.error('Microphone error:', err);
                alert('Could not access microphone');
            }
        }
    });
}

// ==============================
// Выбор чата
// ==============================
function selectChat(element) {
    const id = parseInt(element.dataset.id);
    const type = element.dataset.type;
    const name = element.dataset.name;
    currentChatId = id;
    currentChatType = type;
    currentChatName = name;
    if (chatTitle) chatTitle.textContent = type === 'group' ? `Group: ${name}` : name;
    if (chatStatus) chatStatus.textContent = '';
    loadMessages(id, type);
    document.querySelectorAll('.chat-list li').forEach(li => li.classList.remove('active'));
    element.classList.add('active');
}

document.querySelectorAll('#users-list li').forEach(li => {
    li.addEventListener('click', () => selectChat(li));
});
document.querySelectorAll('#groups-list li').forEach(li => {
    li.addEventListener('click', () => selectChat(li));
});

// ==============================
// Создание группы
// ==============================
if (newGroupBtn) {
    newGroupBtn.addEventListener('click', () => {
        if (groupModal) groupModal.style.display = 'block';
    });
}
if (createGroupBtn) {
    createGroupBtn.addEventListener('click', () => {
        if (groupModal) groupModal.style.display = 'block';
    });
}
if (closeModal) {
    closeModal.addEventListener('click', () => {
        if (groupModal) groupModal.style.display = 'none';
    });
}
window.addEventListener('click', (e) => {
    if (e.target === groupModal) groupModal.style.display = 'none';
});

if (createGroupSubmit) {
    createGroupSubmit.addEventListener('click', async () => {
        const name = groupNameInput.value.trim();
        if (!name) return alert('Group name required');
        const checkboxes = document.querySelectorAll('#members-list input:checked');
        const members = Array.from(checkboxes).map(cb => parseInt(cb.value));
        const resp = await fetch('/create_group', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, members })
        });
        const data = await resp.json();
        if (data.success) {
            groupModal.style.display = 'none';
            location.reload();
        } else {
            alert('Error creating group');
        }
    });
}

// ==============================
// Socket.IO
// ==============================
// Исправлено =>
socket.on('connect', () => {
    console.log('Connected');
});

// Исправлено && и =>
socket.on('new_message', (msg) => {
    if (currentChatType === 'user' && (msg.sender_id === currentChatId || msg.receiver_id === currentChatId)) {
        addMessageToChat(msg);
        if (msg.sender_id !== currentUser.id) {
            fetch('/api/mark_read', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message_ids: [msg.id] })
            });
        }
    } else if (currentChatType === 'group' && msg.group_id === currentChatId) {
        addMessageToChat(msg);
    }
});

// Исправлен селектор и =>
socket.on('message_status', (data) => {
    const msgWrapper = document.querySelector(`.message-wrapper[data-id="${data.message_id}"] .message-status`);
    if (msgWrapper) msgWrapper.textContent = data.status === 'read' ? '✓✓' : '✓✓';
});

// Исправлено && и =>
socket.on('typing', (data) => {
    if (data.chat_id === currentChatId && data.user_id !== currentUser.id) {
        showTypingIndicator(data.user_id, data.is_typing);
    }
});

// Исправлен селектор и =>
socket.on('user_status', (data) => {
    const contactLi = document.querySelector(`#users-list li[data-id="${data.user_id}"]`);
    if (contactLi) {
        const statusDiv = contactLi.querySelector('.contact-status');
        if (statusDiv) {
            statusDiv.className = `contact-status ${data.status === 'online' ? 'online' : 'offline'}`;
            if (data.status === 'offline' && data.last_seen) {
                statusDiv.title = `Last seen: ${new Date(data.last_seen * 1000).toLocaleString()}`;
            }
        }
    }
    if (currentChatType === 'user' && currentChatId === data.user_id && chatStatus) {
        chatStatus.textContent = data.status === 'online' ? 'Online' : 'Offline';
    }
});

socket.on('group_created', () => location.reload());
socket.on('group_member_added', () => location.reload());