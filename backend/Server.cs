using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace CodeGardenServer
{
    class Program
    {
        private static string RootDir;
        private static string DataFile;
        private static readonly object DbLock = new object();
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        private static int Port = 8080;

        static void Main(string[] args)
        {
            Json.MaxJsonLength = 32 * 1024 * 1024;
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            RootDir = Path.GetFullPath(Path.Combine(exeDir, ".."));
            if (!File.Exists(Path.Combine(RootDir, "index.html")))
            {
                RootDir = Path.GetFullPath(Directory.GetCurrentDirectory());
            }

            string dataDir = Path.Combine(RootDir, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            DataFile = Path.Combine(dataDir, "db.json");

            string envPort = Environment.GetEnvironmentVariable("PORT");
            int parsed;
            if (!string.IsNullOrEmpty(envPort) && int.TryParse(envPort, out parsed)) Port = parsed;
            for (int i = 0; i < args.Length; i++)
            {
                if ((args[i] == "--port" || args[i] == "-p") && i + 1 < args.Length && int.TryParse(args[i + 1], out parsed))
                {
                    Port = parsed;
                }
                else if (int.TryParse(args[i], out parsed))
                {
                    Port = parsed;
                }
            }

            EnsureDb();

            TcpListener listener = new TcpListener(IPAddress.Loopback, Port);
            try
            {
                listener.Start();
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Failed to start server on http://127.0.0.1:" + Port + "/ : " + ex.Message);
                Environment.Exit(1);
                return;
            }

            Console.WriteLine("Code Garden Adventure server running at http://localhost:" + Port + "/");
            Console.WriteLine("Serving files from: " + RootDir);
            Console.WriteLine("Database file: " + DataFile);
            Console.WriteLine("Press Ctrl+C to stop.");

            while (true)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { HandleClient(client); });
                }
                catch (SocketException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("Accept error: " + ex.Message);
                }
            }
        }

        private static Dictionary<string, object> CreateDefaultDb()
        {
            var db = new Dictionary<string, object>();
            var state = new Dictionary<string, object>();
            state["hero"] = null;
            state["settings"] = null;
            state["coins"] = 0;
            state["levels"] = new Dictionary<string, object>();
            state["stickers"] = 0;
            state["owned"] = new Dictionary<string, object>();
            state["look"] = new Dictionary<string, object> { { "d", 0 }, { "s", 0 }, { "h", 0 }, { "a", -1 } };
            state["outputs"] = new Dictionary<string, object>();
            state["session"] = null;

            db["state"] = state;
            db["leaderboard"] = new List<object>();
            db["codes"] = CreateSampleCodes();
            return db;
        }

        private static List<object> CreateSampleCodes()
        {
            var list = new List<object>();
            list.Add(MakeCodeEntry(
                "sample-java",
                "Hello Garden (Java)",
                "java",
                "public class Garden {\n    public static void main(String[] args) {\n        int flowers = 5;\n        for (int i = 1; i <= flowers; i++) {\n            System.out.println(\"Flower \" + i);\n        }\n    }\n}",
                true
            ));
            list.Add(MakeCodeEntry(
                "sample-python",
                "Count Seeds (Python)",
                "python",
                "def plant_seeds(count):\n    total = 0\n    for i in range(count):\n        total = total + 1\n        print(\"Planted seed\", i + 1)\n    return total\n\nplant_seeds(3)",
                true
            ));
            list.Add(MakeCodeEntry(
                "sample-js",
                "Sunny Greeting (JS)",
                "javascript",
                "function greet(name) {\n    const msg = \"Hello, \" + name + \"!\";\n    if (name.length > 0) {\n        console.log(msg);\n    }\n    return msg;\n}",
                true
            ));
            return list;
        }

        private static Dictionary<string, object> MakeCodeEntry(string id, string title, string lang, string code, bool isSample)
        {
            List<string> nonEmpty = ExtractLines(code);
            var entry = new Dictionary<string, object>();
            entry["id"] = id;
            entry["title"] = title;
            entry["lang"] = lang;
            entry["code"] = code;
            entry["lineCount"] = nonEmpty.Count;
            entry["isSample"] = isSample;
            entry["createdAt"] = DateTime.UtcNow.ToString("o");
            return entry;
        }

        private static List<string> ExtractLines(string code)
        {
            var result = new List<string>();
            if (string.IsNullOrEmpty(code)) return result;
            string[] raw = code.Replace("\r\n", "\n").Split('\n');
            for (int i = 0; i < raw.Length; i++)
            {
                string t = raw[i].Trim();
                if (t.Length > 0) result.Add(t);
            }
            return result;
        }

        private static void EnsureDb()
        {
            lock (DbLock)
            {
                if (!File.Exists(DataFile))
                {
                    SaveDbLocked(CreateDefaultDb());
                }
            }
        }

        private static Dictionary<string, object> LoadDbLocked()
        {
            if (!File.Exists(DataFile))
            {
                var def = CreateDefaultDb();
                SaveDbLocked(def);
                return def;
            }
            try
            {
                string raw = File.ReadAllText(DataFile, Encoding.UTF8);
                var obj = Json.Deserialize<Dictionary<string, object>>(raw);
                if (obj == null) return CreateDefaultDb();
                if (!obj.ContainsKey("state") || !(obj["state"] is Dictionary<string, object>))
                    obj["state"] = CreateDefaultDb()["state"];
                if (!obj.ContainsKey("leaderboard") || !(obj["leaderboard"] is ArrayList))
                    obj["leaderboard"] = new ArrayList();
                if (!obj.ContainsKey("codes") || !(obj["codes"] is ArrayList))
                    obj["codes"] = new ArrayList(CreateSampleCodes());
                return obj;
            }
            catch
            {
                return CreateDefaultDb();
            }
        }

        private static void SaveDbLocked(Dictionary<string, object> db)
        {
            string json = Json.Serialize(db);
            string tmp = DataFile + ".tmp";
            File.WriteAllText(tmp, json, new UTF8Encoding(false));
            if (File.Exists(DataFile)) File.Delete(DataFile);
            File.Move(tmp, DataFile);
        }

        private static void HandleClient(TcpClient client)
        {
            using (client)
            {
                try
                {
                    client.ReceiveTimeout = 10000;
                    client.SendTimeout = 15000;
                    NetworkStream stream = client.GetStream();

                    byte[] buf = new byte[8192];
                    MemoryStream headerBuf = new MemoryStream();
                    int headerEnd = -1;
                    while (headerEnd < 0)
                    {
                        int n = stream.Read(buf, 0, buf.Length);
                        if (n <= 0) break;
                        headerBuf.Write(buf, 0, n);
                        headerEnd = FindHeaderEnd(headerBuf.GetBuffer(), (int)headerBuf.Length);
                        if (headerBuf.Length > 1024 * 1024) break;
                    }

                    if (headerEnd < 0) return;

                    byte[] allBytes = headerBuf.GetBuffer();
                    int totalRead = (int)headerBuf.Length;
                    string headerText = Encoding.ASCII.GetString(allBytes, 0, headerEnd);
                    string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.None);
                    if (lines.Length == 0) return;

                    string[] reqLine = lines[0].Split(' ');
                    if (reqLine.Length < 2) return;
                    string method = reqLine[0].ToUpperInvariant();
                    string rawTarget = reqLine[1];

                    int contentLength = 0;
                    for (int i = 1; i < lines.Length; i++)
                    {
                        int col = lines[i].IndexOf(':');
                        if (col > 0)
                        {
                            string hn = lines[i].Substring(0, col).Trim();
                            string hv = lines[i].Substring(col + 1).Trim();
                            if (hn.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                            {
                                int.TryParse(hv, out contentLength);
                            }
                        }
                    }

                    int bodyStart = headerEnd + 4;
                    int alreadyBody = totalRead - bodyStart;
                    byte[] bodyBytes = new byte[contentLength];
                    if (contentLength > 0)
                    {
                        int copied = Math.Min(alreadyBody, contentLength);
                        if (copied > 0) Array.Copy(allBytes, bodyStart, bodyBytes, 0, copied);
                        int offset = copied;
                        while (offset < contentLength)
                        {
                            int n = stream.Read(bodyBytes, offset, contentLength - offset);
                            if (n <= 0) break;
                            offset += n;
                        }
                    }

                    string bodyStr = contentLength > 0 ? Encoding.UTF8.GetString(bodyBytes) : "";

                    string path = rawTarget;
                    string query = "";
                    int qIdx = rawTarget.IndexOf('?');
                    if (qIdx >= 0)
                    {
                        path = rawTarget.Substring(0, qIdx);
                        query = rawTarget.Substring(qIdx + 1);
                    }

                    if (method == "OPTIONS")
                    {
                        WriteResponse(stream, 204, "No Content", "text/plain; charset=utf-8", new byte[0]);
                        return;
                    }

                    if (path.StartsWith("/api/"))
                    {
                        HandleApi(stream, method, path, query, bodyStr);
                    }
                    else
                    {
                        HandleStatic(stream, path);
                    }
                }
                catch
                {
                }
            }
        }

        private static int FindHeaderEnd(byte[] buf, int len)
        {
            for (int i = 0; i <= len - 4; i++)
            {
                if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10)
                {
                    return i;
                }
            }
            return -1;
        }

        private static string GetQueryParam(string query, string key)
        {
            if (string.IsNullOrEmpty(query)) return null;
            string[] parts = query.Split('&');
            for (int i = 0; i < parts.Length; i++)
            {
                string[] kv = parts[i].Split(new[] { '=' }, 2);
                if (kv.Length == 2 && Uri.UnescapeDataString(kv[0]) == key)
                {
                    return Uri.UnescapeDataString(kv[1].Replace('+', ' '));
                }
            }
            return null;
        }

        private static Dictionary<string, object> ReadJsonBody(string body)
        {
            if (string.IsNullOrWhiteSpace(body)) return new Dictionary<string, object>();
            var parsed = Json.Deserialize<Dictionary<string, object>>(body);
            return parsed ?? new Dictionary<string, object>();
        }

        private static void WriteResponse(NetworkStream stream, int code, string reason, string contentType, byte[] data)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(code).Append(' ').Append(reason).Append("\r\n");
            sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
            sb.Append("Content-Length: ").Append(data.Length).Append("\r\n");
            sb.Append("Access-Control-Allow-Origin: *\r\n");
            sb.Append("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS\r\n");
            sb.Append("Access-Control-Allow-Headers: Content-Type\r\n");
            sb.Append("Cache-Control: no-cache\r\n");
            sb.Append("Connection: close\r\n\r\n");
            byte[] hdr = Encoding.ASCII.GetBytes(sb.ToString());
            stream.Write(hdr, 0, hdr.Length);
            if (data.Length > 0) stream.Write(data, 0, data.Length);
            stream.Flush();
        }

        private static void WriteJson(NetworkStream stream, int status, object payload)
        {
            string json = Json.Serialize(payload);
            byte[] buf = Encoding.UTF8.GetBytes(json);
            string reason = status == 200 ? "OK" : status == 400 ? "Bad Request" : status == 404 ? "Not Found" : "Error";
            WriteResponse(stream, status, reason, "application/json; charset=utf-8", buf);
        }

        private static void HandleApi(NetworkStream stream, string method, string path, string query, string bodyStr)
        {
            if (path == "/api/health" && method == "GET")
            {
                WriteJson(stream, 200, new Dictionary<string, object>
                {
                    { "ok", true },
                    { "server", "Code Garden Adventure" },
                    { "port", Port },
                    { "time", DateTime.UtcNow.ToString("o") }
                });
                return;
            }

            if (path == "/api/state" && method == "GET")
            {
                lock (DbLock)
                {
                    var db = LoadDbLocked();
                    WriteJson(stream, 200, new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "state", db["state"] },
                        { "leaderboard", db["leaderboard"] },
                        { "codes", db["codes"] }
                    });
                }
                return;
            }

            if (path == "/api/state" && (method == "POST" || method == "PUT"))
            {
                var body = ReadJsonBody(bodyStr);
                lock (DbLock)
                {
                    var db = LoadDbLocked();
                    var state = (Dictionary<string, object>)db["state"];
                    string[] allowed = { "hero", "settings", "coins", "levels", "stickers", "owned", "look", "outputs", "session" };
                    for (int i = 0; i < allowed.Length; i++)
                    {
                        string k = allowed[i];
                        if (body.ContainsKey(k)) state[k] = body[k];
                    }
                    SaveDbLocked(db);
                    WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "state", state } });
                }
                return;
            }

            if (path == "/api/leaderboard")
            {
                if (method == "GET")
                {
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "leaderboard", db["leaderboard"] } });
                    }
                    return;
                }
                if (method == "POST")
                {
                    var body = ReadJsonBody(bodyStr);
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        var lbObj = db["leaderboard"];
                        var list = new List<Dictionary<string, object>>();
                        var enumObj = lbObj as IEnumerable;
                        if (enumObj != null)
                        {
                            foreach (var item in enumObj)
                            {
                                var d = item as Dictionary<string, object>;
                                if (d != null) list.Add(d);
                            }
                        }

                        string name = body.ContainsKey("n") && body["n"] != null ? body["n"].ToString().Trim() : "Sprout";
                        if (name.Length == 0) name = "Sprout";
                        if (name.Length > 12) name = name.Substring(0, 12);

                        int sc = ToInt(body.ContainsKey("s") ? body["s"] : 0);
                        int gd = ToInt(body.ContainsKey("g") ? body["g"] : 0);
                        int bs = ToInt(body.ContainsKey("b") ? body["b"] : 0);
                        string dt = body.ContainsKey("d") && body["d"] != null ? body["d"].ToString() : DateTime.Now.ToShortDateString();

                        var entry = new Dictionary<string, object>
                        {
                            { "n", name },
                            { "s", sc },
                            { "g", gd },
                            { "b", bs },
                            { "d", dt },
                            { "ts", DateTime.UtcNow.ToString("o") }
                        };
                        list.Add(entry);
                        list.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
                        {
                            return ToInt(b["s"]).CompareTo(ToInt(a["s"]));
                        });
                        if (list.Count > 30) list = list.GetRange(0, 30);

                        db["leaderboard"] = list;
                        SaveDbLocked(db);
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "leaderboard", list } });
                    }
                    return;
                }
                if (method == "DELETE")
                {
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        db["leaderboard"] = new List<object>();
                        SaveDbLocked(db);
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "leaderboard", db["leaderboard"] } });
                    }
                    return;
                }
            }

            if (path == "/api/codes")
            {
                if (method == "GET")
                {
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "codes", db["codes"] } });
                    }
                    return;
                }
                if (method == "POST")
                {
                    var body = ReadJsonBody(bodyStr);
                    string code = body.ContainsKey("code") && body["code"] != null ? body["code"].ToString() : "";
                    if (string.IsNullOrWhiteSpace(code))
                    {
                        WriteJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Empty code" } });
                        return;
                    }
                    string title = body.ContainsKey("title") && body["title"] != null ? body["title"].ToString().Trim() : "";
                    if (title.Length == 0)
                    {
                        List<string> lines = ExtractLines(code);
                        title = lines.Count > 0 ? lines[0] : "My Program";
                        if (title.Length > 36) title = title.Substring(0, 36) + "...";
                    }
                    string lang = GuessLang(code);
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        var codesEnum = db["codes"] as IEnumerable;
                        var list = new List<Dictionary<string, object>>();
                        Dictionary<string, object> existing = null;
                        if (codesEnum != null)
                        {
                            foreach (var item in codesEnum)
                            {
                                var d = item as Dictionary<string, object>;
                                if (d != null)
                                {
                                    if (d.ContainsKey("code") && d["code"] != null && d["code"].ToString() == code)
                                    {
                                        existing = d;
                                    }
                                    list.Add(d);
                                }
                            }
                        }
                        if (existing == null)
                        {
                            existing = MakeCodeEntry("code-" + DateTime.UtcNow.Ticks, title, lang, code, false);
                            list.Insert(0, existing);
                            if (list.Count > 25) list = list.GetRange(0, 25);
                            db["codes"] = list;
                            SaveDbLocked(db);
                        }
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "item", existing }, { "codes", list } });
                    }
                    return;
                }
                if (method == "DELETE")
                {
                    string id = GetQueryParam(query, "id");
                    lock (DbLock)
                    {
                        var db = LoadDbLocked();
                        var codesEnum = db["codes"] as IEnumerable;
                        var list = new List<Dictionary<string, object>>();
                        if (codesEnum != null)
                        {
                            foreach (var item in codesEnum)
                            {
                                var d = item as Dictionary<string, object>;
                                if (d != null)
                                {
                                    bool isSample = d.ContainsKey("isSample") && Convert.ToBoolean(d["isSample"]);
                                    string did = d.ContainsKey("id") && d["id"] != null ? d["id"].ToString() : "";
                                    if (!string.IsNullOrEmpty(id) && did == id && !isSample) continue;
                                    list.Add(d);
                                }
                            }
                        }
                        db["codes"] = list;
                        SaveDbLocked(db);
                        WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true }, { "codes", list } });
                    }
                    return;
                }
            }

            if (path == "/api/output" && method == "POST")
            {
                var body = ReadJsonBody(bodyStr);
                string code = body.ContainsKey("code") && body["code"] != null ? body["code"].ToString() : "";
                string output = body.ContainsKey("output") && body["output"] != null ? body["output"].ToString() : "";
                if (code.Length == 0)
                {
                    WriteJson(stream, 400, new Dictionary<string, object> { { "ok", false }, { "error", "Missing code" } });
                    return;
                }
                lock (DbLock)
                {
                    var db = LoadDbLocked();
                    var state = (Dictionary<string, object>)db["state"];
                    var outputs = state["outputs"] as Dictionary<string, object>;
                    if (outputs == null)
                    {
                        outputs = new Dictionary<string, object>();
                        state["outputs"] = outputs;
                    }
                    outputs[code] = output;
                    SaveDbLocked(db);
                }
                WriteJson(stream, 200, new Dictionary<string, object> { { "ok", true } });
                return;
            }

            if (path == "/api/analyze" && method == "POST")
            {
                var body = ReadJsonBody(bodyStr);
                string code = body.ContainsKey("code") && body["code"] != null ? body["code"].ToString() : "";
                List<string> lines = ExtractLines(code);
                var analyzed = new List<Dictionary<string, object>>();
                for (int i = 0; i < lines.Count; i++)
                {
                    analyzed.Add(new Dictionary<string, object>
                    {
                        { "line", i + 1 },
                        { "text", lines[i] },
                        { "explanation", ExplainLine(lines[i]) }
                    });
                }
                WriteJson(stream, 200, new Dictionary<string, object>
                {
                    { "ok", true },
                    { "lang", GuessLang(code) },
                    { "lineCount", lines.Count },
                    { "lines", analyzed }
                });
                return;
            }

            WriteJson(stream, 404, new Dictionary<string, object> { { "ok", false }, { "error", "API route not found" } });
        }

        private static string GuessLang(string code)
        {
            if (Regex.IsMatch(code, @"\b(public\s+class|System\.out\.print|Scanner)\b")) return "java";
            if (Regex.IsMatch(code, @"(^\s*def\s+\w+|^\s*import\s+\w+|\bprint\()", RegexOptions.Multiline)) return "python";
            if (Regex.IsMatch(code, @"\b(console\.log|const\s+|let\s+|function\s+)\b")) return "javascript";
            if (Regex.IsMatch(code, @"#include\s*<|std::cout")) return "cpp";
            if (Regex.IsMatch(code, @"<\/?[a-zA-Z]+[^>]*>")) return "html";
            return "code";
        }

        private static string ExplainLine(string line)
        {
            string t = line.Trim();
            if (Regex.IsMatch(t, @"^(\/\/|\/\*|\*|<!--|#(?!include)\s)")) return "A secret note! The computer ignores it.";
            if (Regex.IsMatch(t, @"^(import|from|#include|using|package)\b|require\(")) return "Borrowing tools from another toolbox!";
            if (Regex.IsMatch(t, @"^(export\s+)?(async\s+)?(function|def|func|fn)\b|=>")) return "A recipe! Give it a name, use it any time.";
            if (Regex.IsMatch(t, @"\bclass\s+\w")) return "A blueprint for making things.";
            if (Regex.IsMatch(t, @"^(\}\s*)?(if|elif|else)\b")) return "A yes-or-no question. The answer picks the path!";
            if (Regex.IsMatch(t, @"^(for|while|do)\b|\.forEach|\.map\(")) return "A loop! Round and round it goes.";
            if (Regex.IsMatch(t, @"^return\b")) return "Hands the answer back. Here you go!";
            if (Regex.IsMatch(t, @"console\.log|print|System\.out|cout|echo")) return "Shouts a message on the screen!";
            if (Regex.IsMatch(t, @"^<\/?[a-zA-Z!]")) return "A building block for the web page.";
            if (Regex.IsMatch(t, @"^(const|let|var|int|float|double|String|char|bool|boolean|auto|long)\b|^[\w.\[\]]+\s*[+\-*/]?=[^=]")) return "A labelled box that keeps something safe.";
            if (Regex.IsMatch(t, @"^[\}\)\]>;,]+;?$|^end\b")) return "Closes the door we opened before.";
            if (Regex.IsMatch(t, @"\{$|\:$")) return "Opens a door. The lines inside stick together.";
            if (Regex.IsMatch(t, @"\w+\(.*\)")) return "Calls a helper to do a job!";
            return "One step. The computer goes line by line.";
        }

        private static int ToInt(object val)
        {
            if (val == null) return 0;
            int n;
            if (int.TryParse(val.ToString(), out n)) return n;
            return 0;
        }

        private static void HandleStatic(NetworkStream stream, string urlPath)
        {
            string rel = Uri.UnescapeDataString(urlPath).TrimStart('/');
            if (string.IsNullOrEmpty(rel)) rel = "index.html";
            rel = rel.Replace('/', Path.DirectorySeparatorChar);

            string full = Path.GetFullPath(Path.Combine(RootDir, rel));
            if (!full.StartsWith(RootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                byte[] msg = Encoding.UTF8.GetBytes("Not Found");
                WriteResponse(stream, 404, "Not Found", "text/plain; charset=utf-8", msg);
                return;
            }

            string ext = Path.GetExtension(full).ToLowerInvariant();
            string mime = GetMimeType(ext);
            byte[] data = File.ReadAllBytes(full);
            WriteResponse(stream, 200, "OK", mime, data);
        }

        private static string GetMimeType(string ext)
        {
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".webp": return "image/webp";
                case ".svg": return "image/svg+xml; charset=utf-8";
                default: return "application/octet-stream";
            }
        }
    }
}
