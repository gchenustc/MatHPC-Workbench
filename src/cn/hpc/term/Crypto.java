package cn.hpc.term;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;

/**
 * Password-based encryption for configuration backups that contain credentials.
 * PBKDF2-HMAC-SHA256 derives the key; AES-256-GCM provides confidentiality and detects
 * tampering. Only the JDK is used, so no extra dependency ships with the app.
 */
final class Crypto {
    private Crypto() {}

    private static final String ALG = "AES/GCM/NoPadding";
    private static final int ITERATIONS = 210000;
    private static final int KEY_BITS = 256;
    private static final int SALT_BYTES = 16;
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final String PREFIX = "rdt-enc-v1:";

    static String encrypt(String plain, String password) throws Exception {
        if (password == null || password.length() < 8) throw new IllegalArgumentException("口令至少 8 位");
        SecureRandom rnd = new SecureRandom();
        byte[] salt = new byte[SALT_BYTES], iv = new byte[IV_BYTES];
        rnd.nextBytes(salt); rnd.nextBytes(iv);
        SecretKey key = derive(password, salt, ITERATIONS);
        Cipher c = Cipher.getInstance(ALG);
        c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
        byte[] cipherText = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(intBytes(ITERATIONS));
        out.writeBytes(salt);
        out.writeBytes(iv);
        out.writeBytes(cipherText);
        return PREFIX + Base64.getEncoder().encodeToString(out.toByteArray());
    }

    static String decrypt(String stored, String password) throws Exception {
        if (stored == null || !stored.startsWith(PREFIX)) throw new IllegalArgumentException("不是加密备份");
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        raw.writeBytes(Base64.getDecoder().decode(stored.substring(PREFIX.length())));
        byte[] all = raw.toByteArray();
        if (all.length < 4 + SALT_BYTES + IV_BYTES + 16) throw new IllegalArgumentException("加密备份已损坏");
        int iterations = readInt(all, 0);
        if (iterations < 10000 || iterations > 5000000) throw new IllegalArgumentException("加密参数异常");
        byte[] salt = Arrays.copyOfRange(all, 4, 4 + SALT_BYTES);
        byte[] iv = Arrays.copyOfRange(all, 4 + SALT_BYTES, 4 + SALT_BYTES + IV_BYTES);
        byte[] cipherText = Arrays.copyOfRange(all, 4 + SALT_BYTES + IV_BYTES, all.length);
        SecretKey key = derive(password, salt, iterations);
        Cipher c = Cipher.getInstance(ALG);
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
        return new String(c.doFinal(cipherText), StandardCharsets.UTF_8);
    }

    static boolean isEncrypted(Object value) {
        return value instanceof String && ((String) value).startsWith(PREFIX);
    }

    private static SecretKey derive(String password, byte[] salt, int iterations) throws Exception {
        SecretKeyFactory f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iterations, KEY_BITS);
        try { return new SecretKeySpec(f.generateSecret(spec).getEncoded(), "AES"); }
        finally { spec.clearPassword(); }
    }

    private static byte[] intBytes(int v) {
        return new byte[]{(byte) (v >>> 24), (byte) (v >>> 16), (byte) (v >>> 8), (byte) v};
    }

    private static int readInt(byte[] b, int off) {
        return ((b[off] & 0xff) << 24) | ((b[off + 1] & 0xff) << 16) | ((b[off + 2] & 0xff) << 8) | (b[off + 3] & 0xff);
    }
}
