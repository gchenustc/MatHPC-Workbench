package cn.hpc.term;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;

final class Cp2kLibraryProbe {
    private Cp2kLibraryProbe() {}

    static String commands(Object requests, String home) throws IOException {
        if (requests == null) return "";
        if (!(requests instanceof List<?>)) throw new IOException("无效的 KIND 库检查请求");
        List<?> rows = (List<?>) requests;
        if (rows.isEmpty()) return "";
        if (rows.size() > 96) throw new IOException("KIND 库检查超出单次范围，请分别预检子项目。");
        StringBuilder commands = new StringBuilder();
        for (int i = 0; i < rows.size(); i++) {
            Map<String, Object> row = Json.asObj(rows.get(i));
            String type = Json.opt(row, "type"), element = Json.opt(row, "element"), name = Json.opt(row, "name");
            List<Object> files = Json.asArr(row.get("files"));
            if (!(type.equals("basis") || type.equals("potential")) || !element.matches("[A-Z][a-z]?")
                    || !name.matches("[A-Za-z0-9][A-Za-z0-9_.+*(),/-]{0,119}") || files.isEmpty() || files.size() > 12)
                throw new IOException("无效的 KIND 库检查请求");
            commands.append("rdt_probe_library ").append(i).append(' ').append(type).append(' ')
                    .append(element).append(' ').append(Ssh.shellQuote(name));
            for (Object file : files) {
                if (!(file instanceof String) || ((String) file).isEmpty() || ((String) file).length() > 1024
                        || ((String) file).matches("(?s).*[\\p{Cntrl}].*"))
                    throw new IOException("无效的 KIND 库文件路径");
                commands.append(' ').append(Ssh.shellQuote((String) file));
            }
            commands.append('\n');
        }
        if (commands.length() > 32_000) throw new IOException("KIND 库检查超出单次范围，请分别预检子项目。");
        Path helper = Paths.get(home, "web", "structure", "cp2k-library-probe.sh");
        if (!Files.isRegularFile(helper)) helper = Paths.get("web", "structure", "cp2k-library-probe.sh");
        return "\n" + Files.readString(helper).replace("\r\n", "\n") + "\n" + commands;
    }
}
