# Reads lines of text and prints each one spelled in Latin letters, using the tables in Windows (icu.dll).
$ErrorActionPreference = "Stop"
$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Latin {
    [DllImport("icu.dll", CharSet = CharSet.Unicode, CallingConvention = CallingConvention.Cdecl)]
    static extern IntPtr utrans_openU(string id, int length, int direction, IntPtr rules, int rulesLength, IntPtr error, out int status);
    [DllImport("icu.dll", CharSet = CharSet.Unicode, CallingConvention = CallingConvention.Cdecl)]
    static extern void utrans_transUChars(IntPtr spell, [In, Out] char[] text, ref int length, int capacity, int start, ref int limit, out int status);
    public static IntPtr Open(string id) {
        int status;
        var spell = utrans_openU(id, -1, 0, IntPtr.Zero, 0, IntPtr.Zero, out status);
        return status > 0 ? IntPtr.Zero : spell;
    }
    public static string Spell(IntPtr spell, string line) {
        int status, length = line.Length, limit = line.Length;
        var text = new char[line.Length * 8 + 64];
        line.CopyTo(0, text, 0, line.Length);
        utrans_transUChars(spell, text, ref length, text.Length, 0, ref limit, out status);
        return status > 0 ? line : new string(text, 0, length);
    }
}
"@
# The first two are closer to how English speakers would say it than the general table.
$tables = foreach ($id in "Russian-Latin/BGN", "Greek-Latin/UNGEGN", "Any-Latin") {
    $table = [Latin]::Open($id)
    if ($table -ne [IntPtr]::Zero) { $table }
}
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8
while ($null -ne ($line = $in.ReadLine())) {
    foreach ($table in $tables) { $line = [Latin]::Spell($table, $line) }
    [Console]::Out.WriteLine($line)
}
