<?php
declare(strict_types=1);

require __DIR__ . '/db.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function code_for(string $prefix): string
{
    return $prefix . '-' . strtoupper(bin2hex(random_bytes(4)));
}

function valid_date(mixed $value): bool
{
    if ($value === null || $value === '') {
        return true;
    }
    if (!is_string($value)) {
        return false;
    }
    $date = DateTime::createFromFormat('!Y-m-d', $value);
    return $date && $date->format('Y-m-d') === $value;
}

function create_deadline_notifications(PDO $pdo): void
{
    $days = (int)$pdo->query("SELECT setting_value FROM system_settings WHERE setting_key = 'deadline_alert_days'")->fetchColumn();
    $days = min(14, max(1, $days ?: 3));
    $statement = $pdo->query(
        "SELECT a.employee_id, j.job_code, j.title, j.deadline
         FROM job_assignments a
         JOIN jobs j ON j.id = a.job_id
         JOIN users u ON u.id = a.employee_id AND u.active = 1
         WHERE a.status NOT IN ('Completed', 'Cancelled')
           AND j.deadline IS NOT NULL
           AND j.deadline <= DATE_ADD(CURDATE(), INTERVAL $days DAY)"
    );
    $exists = $pdo->prepare('SELECT 1 FROM notifications WHERE user_id = ? AND title = ? AND message = ? AND DATE(created_at) = CURDATE() LIMIT 1');
    $insert = $pdo->prepare('INSERT INTO notifications (user_id, title, message, type) VALUES (?, ?, ?, ?)');
    foreach ($statement->fetchAll() as $row) {
        $overdue = $row['deadline'] < date('Y-m-d');
        $title = $overdue ? 'Job overdue' : 'Upcoming deadline';
        $message = $overdue
            ? $row['title'] . ' (' . $row['job_code'] . ') is overdue.'
            : $row['title'] . ' (' . $row['job_code'] . ') is due ' . $row['deadline'] . '.';
        $exists->execute([(int)$row['employee_id'], $title, $message]);
        if (!$exists->fetchColumn()) {
            $insert->execute([(int)$row['employee_id'], $title, $message, $overdue ? 'overdue' : 'deadline']);
        }
    }
}

function notify_user(PDO $pdo, int $userId, string $title, string $message, string $type = 'info'): void
{
    $statement = $pdo->prepare('INSERT INTO notifications (user_id, title, message, type) VALUES (?, ?, ?, ?)');
    $statement->execute([$userId, $title, $message, $type]);
}

function can_access_job(PDO $pdo, array $user, int $jobId): bool
{
    if ($user['role'] === 'admin') {
        return true;
    }
    $sql = 'SELECT 1 FROM job_assignments a JOIN jobs j ON j.id = a.job_id WHERE j.id = ? AND ';
    $values = [$jobId];
    if ($user['role'] === 'employee') {
        $sql .= 'a.employee_id = ?';
        $values[] = (int)$user['id'];
    } else {
        $sql .= 'EXISTS (SELECT 1 FROM manager_employees me WHERE me.manager_id = ? AND me.employee_id = a.employee_id)';
        $values[] = (int)$user['id'];
    }
    $statement = $pdo->prepare($sql);
    $statement->execute($values);
    return (bool)$statement->fetchColumn();
}

function assignment_scope(array $user): array
{
    if ($user['role'] === 'employee') {
        return ['a.employee_id = ?', [(int)$user['id']]];
    }
    if ($user['role'] === 'manager') {
        return ['EXISTS (SELECT 1 FROM manager_employees me WHERE me.manager_id = ? AND me.employee_id = a.employee_id)', [(int)$user['id']]];
    }
    return ['1 = 1', []];
}

function visible_assignments(PDO $pdo, array $user): array
{
    [$scope, $values] = assignment_scope($user);
    $statement = $pdo->prepare(
        "SELECT a.id AS assignment_id, a.job_id, a.employee_id, a.status, a.progress, a.manager_approved,
                a.assigned_at, a.completed_at, j.job_code, j.title, j.description, j.priority,
                j.start_date, j.deadline, j.created_by, c.name AS category, u.name AS employee_name, u.user_code AS employee_code
         FROM job_assignments a
         JOIN jobs j ON j.id = a.job_id
         JOIN users u ON u.id = a.employee_id
         LEFT JOIN job_categories c ON c.id = j.category_id
         WHERE $scope
         ORDER BY CASE WHEN j.deadline IS NULL THEN 1 ELSE 0 END, j.deadline ASC, a.assigned_at DESC"
    );
    $statement->execute($values);
    $rows = $statement->fetchAll();
    $today = date('Y-m-d');
    foreach ($rows as &$row) {
        if (!in_array($row['status'], ['Completed', 'Cancelled'], true) && $row['deadline'] && $row['deadline'] < $today) {
            $row['status'] = 'Overdue';
        }
        $row['progress'] = (int)$row['progress'];
        $row['manager_approved'] = (bool)$row['manager_approved'];
    }
    return $rows;
}

function require_csrf(): void
{
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$provided || !hash_equals($_SESSION['csrf_token'] ?? '', $provided)) {
        json_response(['error' => 'Your session token has expired. Refresh the page and try again.'], 419);
    }
}

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET') {
    require_csrf();
}

$uploadedPath = null;
try {
    $pdo = db();

    if ($action === 'setup' && $method === 'POST') {
        if ((int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() !== 0) {
            json_response(['error' => 'Initial setup has already been completed.'], 409);
        }
        $data = request_data();
        $name = trim((string)($data['name'] ?? ''));
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $password = (string)($data['password'] ?? '');
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 10) {
            json_response(['error' => 'Enter a name, valid email, and a password with at least 10 characters.'], 422);
        }
        $pdo->beginTransaction();
        $userCode = code_for('ADM');
        $statement = $pdo->prepare('INSERT INTO users (user_code, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)');
        $statement->execute([$userCode, $name, $email, password_hash($password, PASSWORD_DEFAULT), 'admin']);
        $userId = (int)$pdo->lastInsertId();
        $pdo->prepare('INSERT INTO admins (user_id) VALUES (?)')->execute([$userId]);
        $pdo->commit();
        session_regenerate_id(true);
        $_SESSION['user'] = ['id' => $userId, 'user_code' => $userCode, 'name' => $name, 'email' => $email, 'role' => 'admin'];
        json_response(['user' => current_user()]);
    }

    if ($action === 'login' && $method === 'POST') {
        $data = request_data();
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $password = (string)($data['password'] ?? '');
        $role = (string)($data['role'] ?? '');
        if (!in_array($role, ['admin', 'manager', 'employee'], true) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_response(['error' => 'Enter a valid email, password, and account type.'], 422);
        }
        $statement = $pdo->prepare('SELECT id, user_code, name, email, phone, password_hash, role FROM users WHERE email = ? AND active = 1 LIMIT 1');
        $statement->execute([$email]);
        $user = $statement->fetch();
        if (!$user || $user['role'] !== $role || !password_verify($password, $user['password_hash'])) {
            json_response(['error' => 'That email, password, and account type combination was not found.'], 401);
        }
        session_regenerate_id(true);
        $_SESSION['user'] = make_public_user($user);
        json_response(['user' => current_user()]);
    }

    if ($action === 'logout' && $method === 'POST') {
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
        }
        session_destroy();
        json_response(['ok' => true]);
    }

    if ($action === 'session' && $method === 'GET') {
        $user = current_user();
        if ($user) {
            $statement = $pdo->prepare('SELECT 1 FROM users WHERE id = ? AND role = ? AND active = 1');
            $statement->execute([(int)$user['id'], $user['role']]);
            if (!$statement->fetchColumn()) {
                unset($_SESSION['user']);
                $user = null;
            }
        }
        $count = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        json_response(['user' => $user, 'setup_required' => $count === 0]);
    }

    $user = require_user();

    if ($action === 'dashboard' && $method === 'GET') {
        create_deadline_notifications($pdo);
        $assignments = visible_assignments($pdo, $user);
        $users = [];
        if ($user['role'] === 'admin' || $user['role'] === 'manager') {
            $sql = "SELECT u.id, u.user_code, u.name, u.email, u.phone, u.role, u.active, u.created_at,
                           MAX(COALESCE(e.department, m.department)) AS department, MAX(e.designation) AS designation,
                           MAX(me.manager_id) AS manager_id,
                           COUNT(DISTINCT a.id) AS job_count,
                           SUM(a.status = 'Completed') AS completed_count
                    FROM users u
                    LEFT JOIN employees e ON e.user_id = u.id
                    LEFT JOIN managers m ON m.user_id = u.id
                    LEFT JOIN manager_employees me ON me.employee_id = u.id
                    LEFT JOIN job_assignments a ON a.employee_id = u.id
                    WHERE u.role IN ('employee', 'manager') AND (u.active = 1 OR ? = 'admin')";
            $params = [$user['role']];
            if ($user['role'] === 'manager') {
                $sql .= ' AND (u.id IN (SELECT employee_id FROM manager_employees WHERE manager_id = ?) OR u.id = ?)';
                $params[] = (int)$user['id'];
                $params[] = (int)$user['id'];
            }
            $sql .= ' GROUP BY u.id ORDER BY u.name';
            $statement = $pdo->prepare($sql);
            $statement->execute($params);
            $users = $statement->fetchAll();
        }
        $notificationStatement = $pdo->prepare('SELECT id, title, message, type, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 8');
        $notificationStatement->execute([(int)$user['id']]);
        $categories = $pdo->query('SELECT id, name, color FROM job_categories ORDER BY name')->fetchAll();
        $unread = $pdo->prepare('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL');
        $unread->execute([(int)$user['id']]);
        $settings = $pdo->query('SELECT setting_key, setting_value FROM system_settings')->fetchAll(PDO::FETCH_KEY_PAIR);
        json_response([
            'user' => $user,
            'assignments' => $assignments,
            'users' => $users,
            'notifications' => $notificationStatement->fetchAll(),
            'unread_count' => (int)$unread->fetchColumn(),
            'categories' => $categories,
            'settings' => $settings,
        ]);
    }

    if ($action === 'save_settings' && $method === 'POST') {
        require_roles('admin');
        $data = request_data();
        $workspaceName = trim((string)($data['workspace_name'] ?? ''));
        $alertDays = (int)($data['deadline_alert_days'] ?? 0);
        if (strlen($workspaceName) < 2 || strlen($workspaceName) > 80 || $alertDays < 1 || $alertDays > 14) {
            json_response(['error' => 'Enter a workspace name (2–80 characters) and deadline alert period (1–14 days).'], 422);
        }
        $statement = $pdo->prepare('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
        $statement->execute(['workspace_name', $workspaceName]);
        $statement->execute(['deadline_alert_days', (string)$alertDays]);
        json_response(['ok' => true]);
    }

    if ($action === 'save_user' && $method === 'POST') {
        require_roles('admin');
        $data = request_data();
        $id = (int)($data['id'] ?? 0);
        $name = trim((string)($data['name'] ?? ''));
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $role = (string)($data['role'] ?? 'employee');
        $phone = trim((string)($data['phone'] ?? ''));
        $department = trim((string)($data['department'] ?? ''));
        $designation = trim((string)($data['designation'] ?? ''));
        $managerId = (int)($data['manager_id'] ?? 0);
        $password = (string)($data['password'] ?? '');
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || !in_array($role, ['employee', 'manager'], true) || (!$id && strlen($password) < 10)) {
            json_response(['error' => 'Check the required fields. New accounts need a password with at least 10 characters.'], 422);
        }
        $pdo->beginTransaction();
        if ($id) {
            $existing = $pdo->prepare('SELECT role FROM users WHERE id = ?');
            $existing->execute([$id]);
            $oldRole = $existing->fetchColumn();
            if (!$oldRole || $oldRole === 'admin' || $oldRole !== $role) {
                $pdo->rollBack();
                json_response(['error' => 'This account cannot be edited as the selected role.'], 422);
            }
            $statement = $pdo->prepare('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?');
            $statement->execute([$name, $email, $phone, $id]);
        } else {
            $prefix = $role === 'employee' ? 'EMP' : 'MGR';
            $statement = $pdo->prepare('INSERT INTO users (user_code, name, email, password_hash, phone, role) VALUES (?, ?, ?, ?, ?, ?)');
            $statement->execute([code_for($prefix), $name, $email, password_hash($password, PASSWORD_DEFAULT), $phone, $role]);
            $id = (int)$pdo->lastInsertId();
            $pdo->prepare($role === 'employee' ? 'INSERT INTO employees (user_id, department, designation) VALUES (?, ?, ?)' : 'INSERT INTO managers (user_id, department) VALUES (?, ?)')->execute($role === 'employee' ? [$id, $department, $designation] : [$id, $department]);
        }
        if ($role === 'employee') {
            $pdo->prepare('UPDATE employees SET department = ?, designation = ? WHERE user_id = ?')->execute([$department, $designation, $id]);
            $pdo->prepare('DELETE FROM manager_employees WHERE employee_id = ?')->execute([$id]);
            if ($managerId > 0) {
                $check = $pdo->prepare("SELECT 1 FROM users WHERE id = ? AND role = 'manager' AND active = 1");
                $check->execute([$managerId]);
                if (!$check->fetchColumn()) {
                    $pdo->rollBack();
                    json_response(['error' => 'Select an active manager.'], 422);
                }
                $pdo->prepare('INSERT INTO manager_employees (manager_id, employee_id) VALUES (?, ?)')->execute([$managerId, $id]);
            }
        } else {
            $pdo->prepare('UPDATE managers SET department = ? WHERE user_id = ?')->execute([$department, $id]);
        }
        $pdo->commit();
        json_response(['ok' => true]);
    }

    if ($action === 'delete_user' && $method === 'POST') {
        require_roles('admin');
        $data = request_data();
        $id = (int)($data['id'] ?? 0);
        if (!$id || $id === (int)$user['id']) {
            json_response(['error' => 'You cannot deactivate your own account.'], 422);
        }
        $active = !empty($data['active']) ? 1 : 0;
        $pdo->prepare('UPDATE users SET active = ? WHERE id = ? AND role <> ?')->execute([$active, $id, 'admin']);
        json_response(['ok' => true]);
    }

    if ($action === 'create_job' && $method === 'POST') {
        require_roles('admin', 'manager');
        $data = request_data();
        $title = trim((string)($data['title'] ?? ''));
        $description = trim((string)($data['description'] ?? ''));
        $priority = (string)($data['priority'] ?? 'Medium');
        $categoryId = (int)($data['category_id'] ?? 0);
        $startDate = $data['start_date'] ?? null;
        $deadline = $data['deadline'] ?? null;
        $employeeIds = array_values(array_unique(array_filter(array_map('intval', (array)($data['employee_ids'] ?? [])))));
        if ($title === '' || strlen($title) > 180 || !in_array($priority, ['Low', 'Medium', 'High'], true) || !$employeeIds ||
            !valid_date($startDate) || !valid_date($deadline) || ($startDate && $deadline && $startDate > $deadline)) {
            json_response(['error' => 'Add a job title, select a valid priority, and assign at least one employee.'], 422);
        }
        $employeeCheck = $pdo->prepare("SELECT 1 FROM users WHERE id = ? AND role = 'employee' AND active = 1");
        foreach ($employeeIds as $employeeId) {
            $employeeCheck->execute([$employeeId]);
            if (!$employeeCheck->fetchColumn()) {
                json_response(['error' => 'One or more selected employees are not active.'], 422);
            }
        }
        if ($user['role'] === 'manager') {
            $allowed = $pdo->prepare('SELECT COUNT(*) FROM manager_employees WHERE manager_id = ? AND employee_id = ?');
            foreach ($employeeIds as $employeeId) {
                $allowed->execute([(int)$user['id'], $employeeId]);
                if (!$allowed->fetchColumn()) {
                    json_response(['error' => 'Managers can only assign jobs to employees on their team.'], 403);
                }
            }
        }
        $pdo->beginTransaction();
        $jobCode = code_for('JOB');
        $statement = $pdo->prepare('INSERT INTO jobs (job_code, title, description, category_id, priority, start_date, deadline, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $statement->execute([$jobCode, $title, $description, $categoryId ?: null, $priority, $startDate, $deadline, (int)$user['id']]);
        $jobId = (int)$pdo->lastInsertId();
        $assign = $pdo->prepare('INSERT INTO job_assignments (job_id, employee_id, assigned_by) VALUES (?, ?, ?)');
        foreach ($employeeIds as $employeeId) {
            $assign->execute([$jobId, $employeeId, (int)$user['id']]);
            $assignmentId = (int)$pdo->lastInsertId();
            notify_user($pdo, $employeeId, 'New job assigned', $title . ' (' . $jobCode . ') has been assigned to you.', 'assignment');
            $pdo->prepare("INSERT INTO job_status_history (assignment_id, changed_by, old_status, new_status, note) VALUES (?, ?, NULL, 'Pending', ?)")->execute([$assignmentId, (int)$user['id'], 'Job assigned']);
        }
        $pdo->commit();
        json_response(['ok' => true, 'job_id' => $jobId]);
    }

    if ($action === 'update_job' && $method === 'POST') {
        require_roles('admin', 'manager');
        $data = request_data();
        $jobId = (int)($data['id'] ?? 0);
        $check = $pdo->prepare('SELECT created_by FROM jobs WHERE id = ?');
        $check->execute([$jobId]);
        $createdBy = $check->fetchColumn();
        if (!$createdBy || ($user['role'] === 'manager' && (int)$createdBy !== (int)$user['id'])) {
            json_response(['error' => 'You cannot edit this job.'], 403);
        }
        $title = trim((string)($data['title'] ?? ''));
        $priority = (string)($data['priority'] ?? 'Medium');
        $startDate = $data['start_date'] ?? null;
        $deadline = $data['deadline'] ?? null;
        if ($title === '' || strlen($title) > 180 || !in_array($priority, ['Low', 'Medium', 'High'], true) ||
            !valid_date($startDate) || !valid_date($deadline) || ($startDate && $deadline && $startDate > $deadline)) {
            json_response(['error' => 'Check the job title, priority, and dates.'], 422);
        }
        $pdo->prepare('UPDATE jobs SET title = ?, description = ?, category_id = ?, priority = ?, start_date = ?, deadline = ? WHERE id = ?')
            ->execute([$title, trim((string)($data['description'] ?? '')), (int)($data['category_id'] ?? 0) ?: null, $priority, $startDate ?: null, $deadline ?: null, $jobId]);
        json_response(['ok' => true]);
    }

    if ($action === 'delete_job' && $method === 'POST') {
        require_roles('admin', 'manager');
        $data = request_data();
        $jobId = (int)($data['id'] ?? 0);
        $check = $pdo->prepare('SELECT created_by FROM jobs WHERE id = ?');
        $check->execute([$jobId]);
        $createdBy = $check->fetchColumn();
        if (!$createdBy || ($user['role'] === 'manager' && (int)$createdBy !== (int)$user['id'])) {
            json_response(['error' => 'You cannot delete this job.'], 403);
        }
        $storageDir = private_storage_dir();
        $documents = $pdo->prepare('SELECT storage_name FROM job_documents WHERE job_id = ?');
        $documents->execute([$jobId]);
        $storageNames = $documents->fetchAll(PDO::FETCH_COLUMN);
        $pdo->prepare('DELETE FROM jobs WHERE id = ?')->execute([$jobId]);
        foreach ($storageNames as $storageName) {
            $path = $storageDir . DIRECTORY_SEPARATOR . basename((string)$storageName);
            if (is_file($path) && !unlink($path)) {
                json_response(['error' => 'The job was deleted, but a private document could not be removed.'], 500);
            }
        }
        json_response(['ok' => true]);
    }

    if ($action === 'status' && $method === 'POST') {
        $data = request_data();
        $assignmentId = (int)($data['assignment_id'] ?? 0);
        $status = (string)($data['status'] ?? '');
        $allowedStatuses = ['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled'];
        if (!in_array($status, $allowedStatuses, true)) {
            json_response(['error' => 'Choose a valid job status.'], 422);
        }
        $query = $pdo->prepare('SELECT a.*, j.title FROM job_assignments a JOIN jobs j ON j.id = a.job_id WHERE a.id = ?');
        $query->execute([$assignmentId]);
        $assignment = $query->fetch();
        if (!$assignment || !can_access_job($pdo, $user, (int)$assignment['job_id'])) {
            json_response(['error' => 'You cannot update this assignment.'], 403);
        }
        if ($user['role'] === 'employee' && (int)$assignment['employee_id'] !== (int)$user['id']) {
            json_response(['error' => 'You can only update your own assignments.'], 403);
        }
        if ($status === 'Completed' && $user['role'] === 'employee') {
            $message = 'Completion submitted for manager review';
        } else {
            $message = 'Status changed to ' . $status;
        }
        $progress = $status === 'Completed' ? 100 : (int)($data['progress'] ?? ($status === 'In Progress' ? 35 : $assignment['progress']));
        $approved = $user['role'] === 'manager' && $status === 'Completed' ? 1 : 0;
        $pdo->beginTransaction();
        $pdo->prepare('UPDATE job_assignments SET status = ?, progress = ?, manager_approved = ?, completed_at = ? WHERE id = ?')
            ->execute([$status, min(100, max(0, $progress)), $approved, $status === 'Completed' ? date('Y-m-d H:i:s') : null, $assignmentId]);
        $pdo->prepare('INSERT INTO job_status_history (assignment_id, changed_by, old_status, new_status, note) VALUES (?, ?, ?, ?, ?)')
            ->execute([$assignmentId, (int)$user['id'], $assignment['status'], $status, trim((string)($data['note'] ?? '')) ?: $message]);
        if ($user['role'] === 'employee') {
            $reviewers = $pdo->prepare('SELECT manager_id FROM manager_employees WHERE employee_id = ?');
            $reviewers->execute([(int)$assignment['employee_id']]);
            foreach ($reviewers->fetchAll(PDO::FETCH_COLUMN) as $managerId) {
                notify_user($pdo, (int)$managerId, $status === 'Completed' ? 'Completion awaiting review' : 'Job status updated', $user['name'] . ' updated ' . $assignment['title'] . ' to ' . $status . '.', 'status');
            }
        } else {
            notify_user($pdo, (int)$assignment['employee_id'], 'Job status updated', $assignment['title'] . ' was marked ' . $status . ' by your manager.', 'status');
        }
        $pdo->commit();
        json_response(['ok' => true]);
    }

    if ($action === 'approve' && $method === 'POST') {
        require_roles('admin', 'manager');
        $assignmentId = (int)(request_data()['assignment_id'] ?? 0);
        $query = $pdo->prepare('SELECT a.job_id, a.employee_id, a.status, j.title FROM job_assignments a JOIN jobs j ON j.id = a.job_id WHERE a.id = ?');
        $query->execute([$assignmentId]);
        $assignment = $query->fetch();
        if (!$assignment || !can_access_job($pdo, $user, (int)$assignment['job_id']) || $assignment['status'] !== 'Completed') {
            json_response(['error' => 'This completion is not available for review.'], 422);
        }
        $pdo->prepare('UPDATE job_assignments SET manager_approved = 1 WHERE id = ?')->execute([$assignmentId]);
        $pdo->prepare("INSERT INTO job_status_history (assignment_id, changed_by, old_status, new_status, note) VALUES (?, ?, 'Completed', 'Completed', 'Completion approved')")
            ->execute([$assignmentId, (int)$user['id']]);
        notify_user($pdo, (int)$assignment['employee_id'], 'Completion approved', $assignment['title'] . ' has been approved.', 'success');
        json_response(['ok' => true]);
    }

    if ($action === 'comment' && $method === 'POST') {
        $data = request_data();
        $jobId = (int)($data['job_id'] ?? 0);
        $comment = trim((string)($data['comment'] ?? ''));
        if ($comment === '' || strlen($comment) > 4000 || !can_access_job($pdo, $user, $jobId)) {
            json_response(['error' => 'Enter a comment on a job you can access (up to 4,000 characters).'], 422);
        }
        $pdo->prepare('INSERT INTO job_comments (job_id, user_id, comment) VALUES (?, ?, ?)')->execute([$jobId, (int)$user['id'], $comment]);
        json_response(['ok' => true]);
    }

    if ($action === 'comments' && $method === 'GET') {
        $jobId = (int)($_GET['job_id'] ?? 0);
        if (!can_access_job($pdo, $user, $jobId)) {
            json_response(['error' => 'You cannot view comments on this job.'], 403);
        }
        $statement = $pdo->prepare('SELECT c.comment, c.created_at, u.name, u.role FROM job_comments c JOIN users u ON u.id = c.user_id WHERE c.job_id = ? ORDER BY c.created_at DESC');
        $statement->execute([$jobId]);
        json_response(['comments' => $statement->fetchAll()]);
    }

    if ($action === 'history' && $method === 'GET') {
        $jobId = (int)($_GET['job_id'] ?? 0);
        if (!can_access_job($pdo, $user, $jobId)) {
            json_response(['error' => 'You cannot view history for this job.'], 403);
        }
        $statement = $pdo->prepare(
            'SELECT h.old_status, h.new_status, h.note, h.created_at, u.name
             FROM job_status_history h
             JOIN job_assignments a ON a.id = h.assignment_id
             JOIN users u ON u.id = h.changed_by
             WHERE a.job_id = ?
             ORDER BY h.created_at DESC'
        );
        $statement->execute([$jobId]);
        json_response(['history' => $statement->fetchAll()]);
    }

    if ($action === 'documents' && $method === 'GET') {
        $jobId = (int)($_GET['job_id'] ?? 0);
        if (!can_access_job($pdo, $user, $jobId)) {
            json_response(['error' => 'You cannot view documents for this job.'], 403);
        }
        $statement = $pdo->prepare('SELECT id, original_name, file_size, created_at FROM job_documents WHERE job_id = ? ORDER BY created_at DESC');
        $statement->execute([$jobId]);
        json_response(['documents' => $statement->fetchAll()]);
    }

    if ($action === 'download' && $method === 'GET') {
        $documentId = (int)($_GET['id'] ?? 0);
        $statement = $pdo->prepare('SELECT d.*, j.id AS job_id FROM job_documents d JOIN jobs j ON j.id = d.job_id WHERE d.id = ?');
        $statement->execute([$documentId]);
        $document = $statement->fetch();
        if (!$document || !can_access_job($pdo, $user, (int)$document['job_id'])) {
            json_response(['error' => 'You cannot access this document.'], 403);
        }
        $storageDir = private_storage_dir();
        $path = $storageDir . DIRECTORY_SEPARATOR . basename($document['storage_name']);
        if (!is_file($path)) {
            json_response(['error' => 'This document is no longer available.'], 404);
        }
        header('Content-Type: ' . $document['mime_type']);
        header('Content-Length: ' . (string)$document['file_size']);
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', $document['original_name']) . '"; filename*=UTF-8\'\'' . rawurlencode($document['original_name']));
        header('Cache-Control: private, no-store');
        readfile($path);
        exit;
    }

    if ($action === 'profile' && $method === 'POST') {
        $data = request_data();
        $name = trim((string)($data['name'] ?? ''));
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $phone = trim((string)($data['phone'] ?? ''));
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_response(['error' => 'Enter a name and valid email address.'], 422);
        }
        $pdo->prepare('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?')->execute([$name, $email, $phone, (int)$user['id']]);
        $_SESSION['user']['name'] = $name;
        $_SESSION['user']['email'] = $email;
        $_SESSION['user']['phone'] = $phone;
        json_response(['user' => current_user()]);
    }

    if ($action === 'password' && $method === 'POST') {
        $data = request_data();
        $current = (string)($data['current_password'] ?? '');
        $next = (string)($data['new_password'] ?? '');
        $statement = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
        $statement->execute([(int)$user['id']]);
        $hash = $statement->fetchColumn();
        if (!$hash || !password_verify($current, $hash)) {
            json_response(['error' => 'Current password is incorrect.'], 422);
        }
        if (strlen($next) < 10) {
            json_response(['error' => 'Use at least 10 characters for your new password.'], 422);
        }
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash($next, PASSWORD_DEFAULT), (int)$user['id']]);
        json_response(['ok' => true]);
    }

    if ($action === 'mark_notifications' && $method === 'POST') {
        $pdo->prepare('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL')->execute([(int)$user['id']]);
        json_response(['ok' => true]);
    }

    if ($action === 'upload' && $method === 'POST') {
        $jobId = (int)($_POST['job_id'] ?? 0);
        if (!can_access_job($pdo, $user, $jobId) || empty($_FILES['document']) || $_FILES['document']['error'] !== UPLOAD_ERR_OK) {
            json_response(['error' => 'Choose a document for a job you can access.'], 422);
        }
        $file = $_FILES['document'];
        if ($file['size'] > 8 * 1024 * 1024) {
            json_response(['error' => 'Documents must be 8 MB or smaller.'], 422);
        }
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $allowed = ['application/pdf', 'image/jpeg', 'image/png', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
        if (!in_array($mime, $allowed, true)) {
            json_response(['error' => 'Allowed documents: PDF, JPG, PNG, TXT, DOCX, and XLSX.'], 422);
        }
        $storageDir = private_storage_dir();
        if (!is_dir($storageDir) && !mkdir($storageDir, 0700, true) && !is_dir($storageDir)) {
            json_response(['error' => 'The private document folder could not be created.'], 500);
        }
        $storageName = bin2hex(random_bytes(24));
        $uploadedPath = $storageDir . DIRECTORY_SEPARATOR . $storageName;
        if (!move_uploaded_file($file['tmp_name'], $uploadedPath)) {
            $uploadedPath = null;
            json_response(['error' => 'The document could not be saved.'], 500);
        }
        $statement = $pdo->prepare('INSERT INTO job_documents (job_id, uploaded_by, original_name, storage_name, mime_type, file_size) VALUES (?, ?, ?, ?, ?, ?)');
        $statement->execute([$jobId, (int)$user['id'], basename($file['name']), $storageName, $mime, (int)$file['size']]);
        $uploadedPath = null;
        json_response(['ok' => true]);
    }

    json_response(['error' => 'The requested action was not found.'], 404);
} catch (PDOException $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($uploadedPath && is_file($uploadedPath) && !unlink($uploadedPath)) {
        error_log('JMS could not clean up failed document upload: ' . $uploadedPath);
    }
    error_log('JMS database error: ' . $exception->getMessage());
    $message = str_contains($exception->getMessage(), 'SQLSTATE[HY000] [1049]') || str_contains($exception->getMessage(), 'SQLSTATE[HY000] [2002]')
        ? 'Database connection failed. Check the database settings and import schema.sql.'
        : 'The request could not be completed. Check that the email is not already in use and try again.';
    json_response(['error' => $message], 500);
} catch (Throwable $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($uploadedPath && is_file($uploadedPath) && !unlink($uploadedPath)) {
        error_log('JMS could not clean up failed document upload: ' . $uploadedPath);
    }
    error_log('JMS error: ' . $exception->getMessage());
    json_response(['error' => 'The request could not be completed. Please try again.'], 500);
}
