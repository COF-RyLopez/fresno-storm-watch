/** The front page hands over to Command. A plain page refresh would drop the part after "#", which says what a link opens. */
location.replace(`./command/index.html${location.search}${location.hash}`);
