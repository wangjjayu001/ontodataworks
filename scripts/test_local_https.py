"""Check trust material, renewal and key separation using disposable files."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.x509.oid import NameOID
from prepare_https import prepare


class LocalHttps(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)

    def test_only_server_key_is_mounted_and_leaf_has_local_names(self):
        self.assertTrue(prepare(self.path))
        ca = x509.load_pem_x509_certificate((self.path / 'root-ca.crt').read_bytes())
        leaf = x509.load_pem_x509_certificate((self.path / 'server/localhost.crt').read_bytes())
        leaf.verify_directly_issued_by(ca)
        self.assertEqual(set(leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.DNSName)), {'localhost'})
        self.assertFalse((self.path / 'server/root-ca.key').exists())
        before = (self.path / 'server/localhost.key').read_bytes()
        self.assertFalse(prepare(self.path))
        self.assertEqual(before, (self.path / 'server/localhost.key').read_bytes())

    def test_renewal_preserves_ca(self):
        prepare(self.path)
        ca_bytes = (self.path / 'root-ca.crt').read_bytes()
        ca = x509.load_pem_x509_certificate(ca_bytes)
        key = serialization.load_pem_private_key((self.path / 'root-ca.key').read_bytes(), password=None)
        leaf = x509.load_pem_x509_certificate((self.path / 'server/localhost.crt').read_bytes())
        now = datetime.now(timezone.utc)
        builder = (x509.CertificateBuilder().subject_name(leaf.subject).issuer_name(ca.subject)
                   .public_key(leaf.public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=5)))
        for extension in leaf.extensions:
            builder = builder.add_extension(extension.value, extension.critical)
        (self.path / 'server/localhost.crt').write_bytes(builder.sign(key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM))
        self.assertTrue(prepare(self.path))
        self.assertEqual(ca_bytes, (self.path / 'root-ca.crt').read_bytes())

    def test_missing_ca_private_key_fails_without_replacing_trust_root(self):
        prepare(self.path)
        before = (self.path / 'root-ca.crt').read_bytes()
        (self.path / 'root-ca.key').unlink()
        with self.assertRaisesRegex(RuntimeError, 'Incomplete local CA'):
            prepare(self.path)
        self.assertEqual(before, (self.path / 'root-ca.crt').read_bytes())


if __name__ == '__main__':
    unittest.main()
