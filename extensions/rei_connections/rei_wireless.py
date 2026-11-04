"""Opt-in TLS LAN transport; Android pins the per-install certificate."""
from datetime import datetime, timedelta, timezone
import hashlib
import ipaddress
import os
import ssl
import threading

import rei_connections_core as core

PORT = 43902
_server = None


def certificate():
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID
    folder = core.data_dir() / "wireless"
    folder.mkdir(exist_ok=True)
    cert, key = folder / "certificate.pem", folder / "private-key.pem"
    if not cert.exists() or not key.exists():
        private = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "REI Companion")])
        now = datetime.now(timezone.utc)
        value = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                 .public_key(private.public_key()).serial_number(x509.random_serial_number())
                 .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=730))
                 .add_extension(x509.SubjectAlternativeName([x509.DNSName("rei.local")]), critical=False)
                 .sign(private, hashes.SHA256()))
        # Keys are local app data only, never packaged, printed or sent to Android.
        key.write_bytes(private.private_bytes(serialization.Encoding.PEM,
                        serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        os.chmod(key, 0o600)
        cert.write_bytes(value.public_bytes(serialization.Encoding.PEM))
    value = x509.load_pem_x509_certificate(cert.read_bytes())
    if value.not_valid_after_utc < datetime.now(timezone.utc):
        raise ValueError("Kablosuz sertifikanın süresi doldu; bağlantı ayarlarından yenile")
    return cert, key, hashlib.sha256(value.public_bytes(serialization.Encoding.DER)).hexdigest()


def addresses():
    import socket
    import psutil
    found = []
    for entries in psutil.net_if_addrs().values():
        for entry in entries:
            if entry.family == socket.AF_INET:
                address = ipaddress.ip_address(entry.address)
                if not address.is_loopback and not address.is_link_local and not address.is_global:
                    found.append(str(address))
    return sorted(set(found))


def start(address):
    global _server
    if address not in addresses():
        raise ValueError("Bu bilgisayara ait özel ağ adresini seç")
    if _server is not None:
        if _server.server_address[0] == address:
            return status()
        stop()
    import rei_companion_bridge as bridge
    from http.server import ThreadingHTTPServer
    cert, key, _ = certificate()
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(cert, key)
    server = ThreadingHTTPServer((address, PORT), bridge.Handler)
    server.allowed_hosts = {f"{address}:{PORT}"}
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.daemon_threads = True
    _server = server
    threading.Thread(target=server.serve_forever, name="REI-TLS-Companion", daemon=True).start()
    return status()


def status():
    if _server is None:
        return {"enabled": False}
    return {"enabled": True, "url": f"https://{_server.server_address[0]}:{PORT}",
            "certificate_sha256": certificate()[2]}


def stop():
    global _server
    if _server is not None:
        _server.shutdown()
        _server.server_close()
        _server = None
