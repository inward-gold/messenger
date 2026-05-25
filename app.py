import os
import sqlite3
import time
from datetime import datetime
from flask import Flask, render_template, request, redirect, url_for, session, jsonify, send_from_directory
from flask_socketio import SocketIO, emit, join_room, leave_room
from werkzeug.utils import secure_filename
from werkzeug.security import generate_password_hash, check_password_hash # <-- Безопасные хеши

app = Flask(__name__) # <-- Исправлено __name__
# В продакшене ключ должен быть сложным и храниться в env, но для теста оставим так
app.secret_key = 'super-secret-key-change-me-in-production' 
socketio = SocketIO(app, cors_allowed_origins="*")

DATABASE = 'instance/messenger.db'
UPLOAD_FOLDER = 'static/uploads'
PROFILE_FOLDER = 'static/profile_photos'
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'mp3', 'mp4', 'pdf', 'txt', 'zip'}
MAX_CONTENT_LENGTH = 50 * 1024 * 1024

app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['PROFILE_FOLDER'] = PROFILE_FOLDER
app.config['MAX_CONTENT_LENGTH'] = MAX_CONTENT_LENGTH

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(PROFILE_FOLDER, exist_ok=True)
os.makedirs('instance', exist_ok=True)

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def get_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as db:
        db.execute('''CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            username TEXT,
            profile_photo TEXT,
            last_seen INTEGER
        )''')
        db.execute('''CREATE TABLE IF NOT EXISTS groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            avatar TEXT,
            created_by INTEGER,
            created_at INTEGER
        )''')
        db.execute('''CREATE TABLE IF NOT EXISTS group_members (
            group_id INTEGER,
            user_id INTEGER,
            FOREIGN KEY(group_id) REFERENCES groups(id),
            FOREIGN KEY(user_id) REFERENCES users(id),
            PRIMARY KEY(group_id, user_id)
        )''')
        db.execute('''CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_id INTEGER NOT NULL,
            receiver_id INTEGER,
            group_id INTEGER,
            content TEXT,
            file_path TEXT,
            file_type TEXT,
            timestamp INTEGER,
            status TEXT DEFAULT 'sent',
            reply_to INTEGER,
            FOREIGN KEY(sender_id) REFERENCES users(id),
            FOREIGN KEY(receiver_id) REFERENCES users(id),
            FOREIGN KEY(group_id) REFERENCES groups(id)
        )''')
        db.execute('''CREATE TABLE IF NOT EXISTS reactions (
            message_id INTEGER,
            user_id INTEGER,
            reaction TEXT,
            PRIMARY KEY(message_id, user_id),
            FOREIGN KEY(message_id) REFERENCES messages(id),
            FOREIGN KEY(user_id) REFERENCES users(id)
        )''')
        
        # Проверка колонок для совместимости
        try: db.execute('ALTER TABLE users ADD COLUMN username TEXT')
        except: pass
        try: db.execute('ALTER TABLE users ADD COLUMN profile_photo TEXT')
        except: pass
        try: db.execute('ALTER TABLE users ADD COLUMN last_seen INTEGER')
        except: pass
        try: db.execute('ALTER TABLE messages ADD COLUMN reply_to INTEGER')
        except: pass
        try: 
            db.execute('ALTER TABLE messages ADD COLUMN file_path TEXT')
            db.execute('ALTER TABLE messages ADD COLUMN file_type TEXT')
        except: pass
        
        db.execute('UPDATE users SET username = phone WHERE username IS NULL')
        db.commit()

init_db()

@app.route('/')
def index():
    if 'user_id' in session:
        return redirect(url_for('chat'))
    return render_template('index.html')

@app.route('/register', methods=['POST'])
def register():
    phone = request.form.get('phone')
    password = request.form.get('password')
    if not phone or not password:
        return jsonify({'error': 'Phone and password required'}), 400
    
    # <-- Безопасное хеширование
    hashed = generate_password_hash(password)
    
    try:
        with get_db() as db:
            db.execute('INSERT INTO users (phone, password, username) VALUES (?, ?, ?)',
                       (phone, hashed, phone))
            db.commit()
        user = get_db().execute('SELECT * FROM users WHERE phone = ?', (phone,)).fetchone()
        session['user_id'] = user['id']
        return jsonify({'success': True})
    except sqlite3.IntegrityError:
        return jsonify({'error': 'Phone already exists'}), 400

@app.route('/login', methods=['POST'])
def login():
    phone = request.form.get('phone')
    password = request.form.get('password')
    if not phone or not password:
        return jsonify({'error': 'Phone and password required'}), 400
    
    user = get_db().execute('SELECT * FROM users WHERE phone = ?', (phone,)).fetchone()
    
    # <-- Безопасная проверка пароля
    if user and check_password_hash(user['password'], password):
        session['user_id'] = user['id']
        return jsonify({'success': True})
    else:
        return jsonify({'error': 'Invalid credentials'}), 401

@app.route('/logout')
def logout():
    session.pop('user_id', None)
    return redirect(url_for('index'))

@app.route('/chat')
def chat():
    if 'user_id' not in session:
        return redirect(url_for('index'))
    current_user = get_db().execute('SELECT * FROM users WHERE id = ?', (session['user_id'],)).fetchone()
    users = get_db().execute('SELECT id, phone, username, profile_photo FROM users WHERE id != ?', (session['user_id'],)).fetchall()
    groups = get_db().execute('''
        SELECT g.* FROM groups g
        JOIN group_members gm ON g.id = gm.group_id
        WHERE gm.user_id = ?
    ''', (session['user_id'],)).fetchall()
    return render_template('chat.html', current_user=current_user, users=users, groups=groups)

@app.route('/profile', methods=['GET', 'POST'])
def profile():
    if 'user_id' not in session:
        return redirect(url_for('index'))
    user_id = session['user_id']
    if request.method == 'POST':
        username = request.form.get('username')
        if username:
            with get_db() as db:
                db.execute('UPDATE users SET username = ? WHERE id = ?', (username, user_id))
                db.commit()
        if 'profile_photo' in request.files:
            file = request.files['profile_photo']
            if file and allowed_file(file.filename):
                ext = file.filename.rsplit('.', 1)[1].lower()
                filename = f'profile_{user_id}_{int(time.time())}.{ext}' # Уникальное имя
                filepath = os.path.join(app.config['PROFILE_FOLDER'], filename)
                file.save(filepath)
                with get_db() as db:
                    db.execute('UPDATE users SET profile_photo = ? WHERE id = ?', (filename, user_id))
                    db.commit()
        return redirect(url_for('profile'))
    
    user = get_db().execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
    return render_template('profile.html', user=user)

@app.route('/create_group', methods=['POST'])
def create_group():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    data = request.get_json()
    name = data.get('name')
    member_ids = data.get('members', [])
    if not name:
        return jsonify({'error': 'Group name required'}), 400
    
    with get_db() as db:
        cursor = db.execute('INSERT INTO groups (name, created_by, created_at) VALUES (?, ?, ?)',
                            (name, session['user_id'], int(time.time())))
        group_id = cursor.lastrowid
        db.execute('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', (group_id, session['user_id']))
        for uid in member_ids:
            db.execute('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)', (group_id, uid))
        db.commit()
        
        # Оповещаем создателя и участников
        all_members = [session['user_id']] + member_ids
        for uid in all_members:
            socketio.emit('group_created', {'group_id': group_id, 'name': name}, room=str(uid))
            
    return jsonify({'success': True, 'group_id': group_id})

@app.route('/upload_file', methods=['POST'])
def upload_file():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    if 'file' not in request.files:
        return jsonify({'error': 'No file'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400
    if file and allowed_file(file.filename):
        filename = secure_filename(f"{int(time.time())}_{file.filename}")
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        file.save(filepath)
        file_type = file.content_type
        return jsonify({'success': True, 'file_path': filename, 'file_type': file_type})
    return jsonify({'error': 'File type not allowed'}), 400

# <-- Исправлен маршрут
@app.route('/api/messages/<int:chat_id>')
def api_messages(chat_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    current_id = session['user_id']
    
    with get_db() as db:
        group = db.execute('SELECT id FROM groups WHERE id = ?', (chat_id,)).fetchone()
        if group:
            messages = db.execute('''
                SELECT m.*, u.username, u.profile_photo
                FROM messages m
                JOIN users u ON m.sender_id = u.id
                WHERE m.group_id = ?
                ORDER BY m.timestamp ASC
            ''', (chat_id,)).fetchall()
        else:
            other_id = chat_id
            messages = db.execute('''
                SELECT m.*, u.username, u.profile_photo
                FROM messages m
                JOIN users u ON m.sender_id = u.id
                WHERE (m.sender_id = ? AND m.receiver_id = ?)
                OR (m.sender_id = ? AND m.receiver_id = ?)
                ORDER BY m.timestamp ASC
            ''', (current_id, other_id, other_id, current_id)).fetchall()
            
        # Помечаем как доставленные
        for msg in messages:
            if msg['sender_id'] != current_id and msg['status'] == 'sent':
                db.execute('UPDATE messages SET status = ? WHERE id = ?', ('delivered', msg['id']))
                socketio.emit('message_status', {'message_id': msg['id'], 'status': 'delivered'}, room=str(msg['sender_id']))
        db.commit()
        
    return jsonify([dict(m) for m in messages])

@app.route('/api/send', methods=['POST'])
def send_message():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    data = request.get_json()
    receiver_id = data.get('receiver_id')
    group_id = data.get('group_id')
    content = data.get('content', '')
    file_path = data.get('file_path')
    file_type = data.get('file_type')
    reply_to = data.get('reply_to')
    
    if not (receiver_id or group_id):
        return jsonify({'error': 'Missing receiver'}), 400
        
    with get_db() as db:
        cursor = db.execute('''
            INSERT INTO messages (sender_id, receiver_id, group_id, content, file_path, file_type, reply_to, timestamp, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (session['user_id'], receiver_id, group_id, content, file_path, file_type, reply_to, int(time.time()), 'sent'))
        msg_id = cursor.lastrowid
        db.commit()
        
        msg = db.execute('''
            SELECT m.*, u.username, u.profile_photo
            FROM messages m
            JOIN users u ON m.sender_id = u.id
            WHERE m.id = ?
        ''', (msg_id,)).fetchone()
        msg_dict = dict(msg)
        
        if group_id:
            members = db.execute('SELECT user_id FROM group_members WHERE group_id = ?', (group_id,)).fetchall()
            for member in members:
                socketio.emit('new_message', msg_dict, room=str(member['user_id']))
        else:
            socketio.emit('new_message', msg_dict, room=str(session['user_id']))
            socketio.emit('new_message', msg_dict, room=str(receiver_id))
            
    return jsonify({'success': True, 'message_id': msg_id})

@app.route('/api/mark_read', methods=['POST'])
def mark_read():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    data = request.get_json()
    message_ids = data.get('message_ids', [])
    if not message_ids:
        return jsonify({'success': True})
        
    with get_db() as db:
        placeholders = ','.join('?' * len(message_ids))
        # Безопасный запрос
        query = f'UPDATE messages SET status = "read" WHERE id IN ({placeholders}) AND status != "read"'
        db.execute(query, message_ids)
        db.commit()
        for mid in message_ids:
            msg = db.execute('SELECT sender_id FROM messages WHERE id = ?', (mid,)).fetchone()
            if msg:
                socketio.emit('message_status', {'message_id': mid, 'status': 'read'}, room=str(msg['sender_id']))
                
    return jsonify({'success': True})

@socketio.on('connect')
def handle_connect():
    if 'user_id' in session:
        join_room(str(session['user_id']))
        with get_db() as db:
            db.execute('UPDATE users SET last_seen = ? WHERE id = ?', (int(time.time()), session['user_id']))
            db.commit()
        emit('user_status', {'user_id': session['user_id'], 'status': 'online'}, broadcast=True)

@socketio.on('disconnect')
def handle_disconnect():
    if 'user_id' in session:
        with get_db() as db:
            db.execute('UPDATE users SET last_seen = ? WHERE id = ?', (int(time.time()), session['user_id']))
            db.commit()
        emit('user_status', {'user_id': session['user_id'], 'status': 'offline', 'last_seen': int(time.time())}, broadcast=True)

@socketio.on('typing')
def handle_typing(data):
    if 'user_id' not in session:
        return
    chat_id = data.get('chat_id')
    is_typing = data.get('is_typing', False)
    
    with get_db() as db:
        group = db.execute('SELECT id FROM groups WHERE id = ?', (chat_id,)).fetchone()
        if group:
            members = db.execute('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?', (chat_id, session['user_id'])).fetchall()
            for member in members:
                emit('typing', {'user_id': session['user_id'], 'chat_id': chat_id, 'is_typing': is_typing}, room=str(member['user_id']))
        else:
            emit('typing', {'user_id': session['user_id'], 'chat_id': chat_id, 'is_typing': is_typing}, room=str(chat_id))

if __name__ == '__main__': # <-- Исправлено
    # host='0.0.0.0' позволяет подключаться с других устройств в той же сети
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)