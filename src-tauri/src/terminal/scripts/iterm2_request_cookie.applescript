-- 申請 iTerm2 API 的連線憑證（單次使用）。
-- iTerm2 未執行時直接回傳空字串，不啟動它。
--
-- 回傳以一個空白分隔的 cookie 與 key。
on run argv
	if not (application id "com.googlecode.iterm2" is running) then return ""
	tell application id "com.googlecode.iterm2"
		return request cookie and key for app named "Cue"
	end tell
end run
