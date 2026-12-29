<?php
declare(strict_types=1);

$secureCookie = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
if (session_status() !== PHP_SESSION_ACTIVE) {
    session_set_cookie_params([
        'httponly' => true,
        'secure' => $secureCookie,
        'samesite' => 'Lax',
    ]);
    session_start();
}

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

function db(): PDO
{
    static $connection;
    if ($connection instanceof PDO) {
        return $connection;
    }

    $host = getenv('JMS_DB_HOST') ?: '127.0.0.1';
    $database = getenv('JMS_DB_NAME') ?: 'job_management';
    $username = getenv('JMS_DB_USER') ?: 'root';
    $password = getenv('JMS_DB_PASSWORD') ?: '';
    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $host, $database);
    $connection = new PDO($dsn, $username, $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $connection;
}

function current_user(): ?array
{
    return $_SESSION['user'] ?? null;
}

function private_storage_dir(): string
{
    $configured = getenv('JMS_STORAGE_PATH');
    if ($configured !== false && $configured !== '') {
        return $configured;
    }

    $documentRoot = realpath($_SERVER['DOCUMENT_ROOT'] ?? '');
    $projectParent = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
    if ($documentRoot) {
        $rootPrefix = rtrim($documentRoot, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        if (strcasecmp($projectParent, $documentRoot) === 0 || strncasecmp($projectParent, $rootPrefix, strlen($rootPrefix)) === 0) {
            return dirname($documentRoot) . DIRECTORY_SEPARATOR . 'jms-private-storage';
        }
    }
    return $projectParent . DIRECTORY_SEPARATOR . 'jms-private-storage';
}

function json_response(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function require_user(): array
{
    $user = current_user();
    if (!$user) {
        json_response(['error' => 'Please sign in to continue.'], 401);
    }
    $statement = db()->prepare('SELECT role, active FROM users WHERE id = ?');
    $statement->execute([(int)$user['id']]);
    $account = $statement->fetch();
    if (!$account || !(int)$account['active'] || $account['role'] !== $user['role']) {
        unset($_SESSION['user']);
        json_response(['error' => 'This account is no longer active. Please sign in again.'], 401);
    }
    return $user;
}

function require_roles(string ...$roles): array
{
    $user = require_user();
    if (!in_array($user['role'], $roles, true)) {
        json_response(['error' => 'You do not have permission to do that.'], 403);
    }
    return $user;
}

function request_data(): array
{
    $body = file_get_contents('php://input');
    $data = json_decode($body ?: '', true);
    return is_array($data) ? $data : $_POST;
}

function make_public_user(array $user): array
{
    unset($user['password_hash']);
    return $user;
}
