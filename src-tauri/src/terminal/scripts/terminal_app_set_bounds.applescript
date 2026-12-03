-- 設定 Terminal.app 視窗的位置與大小。
-- 不 activate、不切換焦點；Terminal.app 未執行時直接回傳空字串，不啟動它。
--
-- argv：
--   1. 視窗 ID；空字串表示最前面的視窗（略過最小化的視窗與設定視窗等沒有分頁的視窗）
--   2–5. left、top、right、bottom（點，主螢幕左上角為原點、y 向下，可為負數）
--
-- 找到視窗時回傳 "ok"；找不到時回傳空字串。
on run argv
	set targetId to item 1 of argv
	set newBounds to {(item 2 of argv) as integer, (item 3 of argv) as integer, ¬
		(item 4 of argv) as integer, (item 5 of argv) as integer}

	if not (application id "com.apple.Terminal" is running) then return ""

	if targetId is "" then
		set winId to my frontWindowId()
		if winId is missing value then return ""
	else
		set winId to targetId as integer
	end if

	try
		tell application id "com.apple.Terminal"
			-- 先讀取一次：對不存在的視窗直接設定 bounds 不會回報 -1728。
			get id of window id winId
			set bounds of window id winId to newBounds
		end tell
	on error number errNum
		-- 視窗已關閉：回傳找不到；其他錯誤（例如權限）照常拋出。
		if errNum is -1728 then return ""
		error number errNum
	end try
	return "ok"
end run

on frontWindowId()
	tell application id "com.apple.Terminal"
		set winIds to id of windows
	end tell
	repeat with winId in winIds
		set winId to contents of winId
		try
			tell application id "com.apple.Terminal"
				set w to window id winId
				if (count of tabs of w) > 0 and not (miniaturized of w) then return winId
			end tell
		on error number errNum
			-- 視窗剛被關閉或沒有分頁：看下一個；權限錯誤（-1743）照常拋出。
			if errNum is -1743 then error number errNum
		end try
	end repeat
	return missing value
end frontWindowId
